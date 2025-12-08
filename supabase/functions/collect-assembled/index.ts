// Supabase Edge Function: 조립 데이터 수집기
// 활성화된 assembled_structures의 데이터를 수집하여 assembled_data에 저장
// pg_cron에서 1분마다 호출됨

/// <reference types="https://esm.sh/@supabase/functions-js/src/edge-runtime.d.ts" />

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

// ============================================
// 타입 정의
// ============================================

interface CollectionSettings {
  triggerType: 'interval' | 'source_based'
  triggerSourceId?: string
  triggerInterval: number
  accumulationRules: AccumulationRule[]
  entityIdField?: string
}

interface AccumulationRule {
  sourceId: string
  sourceName?: string
  nodeId: string
  mode: 'latest' | 'accumulate'
  maxItems?: number
}

interface DataNode {
  id: string
  type: 'object' | 'array' | 'field'
  name: string
  sourceId?: string
  sourceName?: string
  fieldKey?: string
  children?: DataNode[]
}

interface DataSourceConfig {
  id: string
  user_id: string
  name: string
  url: string
  method: string
  headers: Record<string, string>
  body: string | null
  auth_type: string
  auth_config: Record<string, string>
  data_path: string
  field_mappings: Record<string, string>
  fetch_interval: number
  is_active: boolean
}

interface AssembledStructure {
  id: string
  user_id: string
  name: string
  root_node: DataNode
  source_ids: string[]
  collection_enabled: boolean
  collection_settings: CollectionSettings
  last_collected_at: string | null
}

// 축적용 데이터 버퍼 (메모리 캐시)
// 키: `${structureId}:${nodeId}`
const dataBuffers: Map<string, { value: unknown; timestamp: Date }[]> = new Map()

// ============================================
// 유틸리티 함수
// ============================================

// 헤더 빌드
function buildHeaders(source: DataSourceConfig): Record<string, string> {
  const headers: Record<string, string> = { ...source.headers }

  if (source.method === 'POST') {
    headers['Content-Type'] = 'application/json'
  }

  switch (source.auth_type) {
    case 'bearer':
      headers['Authorization'] = `Bearer ${source.auth_config?.token || ''}`
      break
    case 'apiKey':
      headers['X-API-Key'] = source.auth_config?.key || ''
      break
    case 'basic':
      headers['Authorization'] = `Basic ${btoa(source.auth_config?.value || '')}`
      break
  }

  return headers
}

// 중첩 경로로 값 추출 (예: "data.items[0].value")
function extractValue(data: unknown, path: string): unknown {
  if (!data || typeof data !== 'object') return null
  if (!path) return data

  const keys = path.split('.')
  let current: unknown = data

  for (const key of keys) {
    if (current === null || current === undefined) return null

    if (typeof current === 'object' && current !== null) {
      // 배열 인덱스 처리 (예: items[0])
      const arrayMatch = key.match(/^(\w+)\[(\d+)\]$/)
      if (arrayMatch) {
        const [, arrayKey, indexStr] = arrayMatch
        const arr = (current as Record<string, unknown>)[arrayKey]
        if (Array.isArray(arr)) {
          current = arr[parseInt(indexStr, 10)]
        } else {
          return null
        }
      } else {
        current = (current as Record<string, unknown>)[key]
      }
    } else {
      return null
    }
  }

  return current
}

// dataPath를 따라 데이터 배열 추출
function extractDataArray(response: unknown, dataPath: string): unknown[] {
  let data = response

  if (dataPath) {
    const paths = dataPath.split('.')
    for (const path of paths) {
      if (data && typeof data === 'object' && path in data) {
        data = (data as Record<string, unknown>)[path]
      }
    }
  }

  if (!Array.isArray(data)) {
    data = [data]
  }

  return data as unknown[]
}

// ============================================
// 데이터 조립 함수
// ============================================

function assembleData(
  structureId: string,
  node: DataNode,
  sourceDataMap: Map<string, unknown>,
  sources: DataSourceConfig[],
  settings: CollectionSettings
): unknown {
  // 필드 노드: 실제 데이터 추출
  if (node.type === 'field' && node.sourceId && node.fieldKey) {
    const sourceData = sourceDataMap.get(node.sourceId)
    if (!sourceData) return null

    // 소스의 data_path와 field_mappings 참조
    const source = sources.find(s => s.id === node.sourceId)

    // data_path로 배열/객체 추출 후 각 항목에서 필드 값 가져오기
    let dataArray: unknown[]
    if (source?.data_path) {
      dataArray = extractDataArray(sourceData, source.data_path)
    } else if (Array.isArray(sourceData)) {
      dataArray = sourceData
    } else {
      dataArray = [sourceData]
    }

    // 각 항목에서 값 추출 (축적 모드)
    const rule = settings?.accumulationRules?.find(r => r.nodeId === node.id)

    if (rule?.mode === 'accumulate') {
      // 축적 모드: 버퍼에 값을 가져오고 새 데이터 배열 반환
      const bufferKey = `${structureId}:${node.id}`
      const buffer = dataBuffers.get(bufferKey) || []

      // 현재 데이터를 버퍼에 추가
      const currentValues = dataArray.map(item => {
        const fieldPath = source?.field_mappings?.[node.fieldKey!] || node.fieldKey!
        return extractValue(item, fieldPath)
      }).filter(v => v !== null)

      // 새로 추출된 값들을 버퍼에 추가
      currentValues.forEach(value => {
        buffer.push({ value, timestamp: new Date() })
      })

      // maxItems 제한 적용
      const maxItems = rule.maxItems || 30
      while (buffer.length > maxItems) {
        buffer.shift()
      }

      // 버퍼 업데이트
      dataBuffers.set(bufferKey, buffer)

      // 값들만 배열로 반환
      return buffer.map(b => b.value)
    }

    // latest 모드: 첫 항목의 값만 반환
    if (dataArray.length > 0) {
      const item = dataArray[0]
      const fieldPath = source?.field_mappings?.[node.fieldKey!] || node.fieldKey!
      return extractValue(item, fieldPath)
    }

    return null
  }

  // 배열 노드: 자식들을 배열로
  if (node.type === 'array' && node.children) {
    return node.children.map(child =>
      assembleData(structureId, child, sourceDataMap, sources, settings)
    )
  }

  // 객체 노드: 자식들을 객체로
  if (node.type === 'object' && node.children) {
    const obj: Record<string, unknown> = {}
    for (const child of node.children) {
      obj[child.name] = assembleData(structureId, child, sourceDataMap, sources, settings)
    }
    return obj
  }

  return null
}

// ============================================
// 단일 구조 수집 처리
// ============================================

async function collectStructure(
  supabase: ReturnType<typeof createClient>,
  structure: AssembledStructure,
  sources: DataSourceConfig[],
  forceCollect: boolean
): Promise<{ success: boolean; message: string }> {
  const settings = structure.collection_settings

  // 수집 주기 체크 (forceCollect가 아닐 경우)
  if (!forceCollect && structure.last_collected_at) {
    const lastCollected = new Date(structure.last_collected_at)
    const now = new Date()
    const intervalMs = (settings?.triggerInterval || 300) * 1000

    if (now.getTime() - lastCollected.getTime() < intervalMs) {
      return {
        success: true,
        message: `아직 수집 주기 전입니다 (${Math.ceil((intervalMs - (now.getTime() - lastCollected.getTime())) / 1000)}초 남음)`
      }
    }
  }

  // 각 소스에서 데이터 가져오기
  const sourceDataMap: Map<string, unknown> = new Map()
  const structureSources = sources.filter(s => structure.source_ids?.includes(s.id))

  for (const source of structureSources) {
    try {
      const headers = buildHeaders(source)
      const options: RequestInit = {
        method: source.method || 'GET',
        headers,
      }

      if (source.method === 'POST' && source.body) {
        options.body = source.body
      }

      const response = await fetch(source.url, options)

      if (!response.ok) {
        console.error(`소스 ${source.name} API 호출 실패: ${response.status}`)
        continue
      }

      const data = await response.json()
      sourceDataMap.set(source.id, data)
    } catch (fetchError) {
      console.error(`소스 ${source.name} 데이터 가져오기 실패:`, fetchError)
    }
  }

  if (sourceDataMap.size === 0) {
    return {
      success: false,
      message: '모든 소스에서 데이터를 가져올 수 없음'
    }
  }

  // 데이터 조립
  const assembledData = assembleData(
    structure.id,
    structure.root_node,
    sourceDataMap,
    structureSources,
    settings
  )

  // assembled_data에 저장
  const { error: insertError } = await supabase
    .from('assembled_data')
    .insert({
      structure_id: structure.id,
      user_id: structure.user_id,
      data: assembledData,
      entity_id: null,
      collected_at: new Date().toISOString()
    })

  if (insertError) {
    return {
      success: false,
      message: `데이터 저장 실패: ${insertError.message}`
    }
  }

  // last_collected_at 업데이트
  await supabase
    .from('assembled_structures')
    .update({ last_collected_at: new Date().toISOString() })
    .eq('id', structure.id)

  return {
    success: true,
    message: '수집 완료'
  }
}

// ============================================
// 메인 핸들러
// ============================================

Deno.serve(async (req) => {
  // CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

    const supabase = createClient(supabaseUrl, supabaseServiceKey)

    // 요청 파라미터 파싱
    let targetStructureId: string | null = null
    let forceCollect = false

    if (req.method === 'POST') {
      try {
        const body = await req.json()
        targetStructureId = body.structureId || null
        forceCollect = body.force || false
      } catch {
        // JSON 파싱 실패시 무시
      }
    }

    // 활성화된 수집 대상 구조 조회
    let query = supabase
      .from('assembled_structures')
      .select('*')
      .eq('collection_enabled', true)
      .eq('is_active', true)

    if (targetStructureId) {
      query = query.eq('id', targetStructureId)
    }

    const { data: structures, error: structuresError } = await query

    if (structuresError) {
      throw new Error(`구조 조회 실패: ${structuresError.message}`)
    }

    if (!structures || structures.length === 0) {
      return new Response(
        JSON.stringify({
          success: true,
          message: '수집할 구조가 없습니다',
          collected: 0
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 모든 필요한 소스 ID 수집
    const allSourceIds = new Set<string>()
    for (const structure of structures as AssembledStructure[]) {
      structure.source_ids?.forEach(id => allSourceIds.add(id))
    }

    // 소스 정보 조회
    const { data: sources, error: sourcesError } = await supabase
      .from('api_data_sources')
      .select('*')
      .in('id', Array.from(allSourceIds))

    if (sourcesError) {
      throw new Error(`소스 조회 실패: ${sourcesError.message}`)
    }

    // 각 구조별 수집 실행
    const results: {
      structureId: string
      structureName: string
      success: boolean
      message: string
    }[] = []

    for (const structure of structures as AssembledStructure[]) {
      try {
        const result = await collectStructure(
          supabase,
          structure,
          sources as DataSourceConfig[],
          forceCollect
        )

        results.push({
          structureId: structure.id,
          structureName: structure.name,
          ...result
        })
      } catch (error) {
        results.push({
          structureId: structure.id,
          structureName: structure.name,
          success: false,
          message: error instanceof Error ? error.message : '알 수 없는 오류'
        })
      }
    }

    const successCount = results.filter(r => r.success && r.message === '수집 완료').length
    const skippedCount = results.filter(r => r.success && r.message !== '수집 완료').length

    return new Response(
      JSON.stringify({
        success: true,
        message: `${successCount}개 구조 수집 완료, ${skippedCount}개 스킵`,
        collected: successCount,
        skipped: skippedCount,
        results
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )

  } catch (error) {
    console.error('수집 오류:', error)

    return new Response(
      JSON.stringify({
        success: false,
        error: error instanceof Error ? error.message : '알 수 없는 오류'
      }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      }
    )
  }
})
