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
  primary_key_field: string | null
}

// entity_time_series의 데이터 타입
interface TimeSeriesRecord {
  id: string
  source_id: string
  entity_id: string
  entity_field: string
  timestamp: string
  fields: Record<string, { value: number | null; text: string; type: string }>
}

// 소스별 시계열 데이터 (여러 레코드)
interface SourceTimeSeriesData {
  latestRecord: TimeSeriesRecord | null  // 최신 1개 (latest 모드용)
  periodRecords: TimeSeriesRecord[]       // 기간 내 모든 레코드 (accumulate 모드용)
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

// 노드 경로로 이전 데이터에서 값 추출
function getValueAtPath(data: unknown, path: string[]): unknown {
  let current = data
  for (const key of path) {
    if (current === null || current === undefined) return null
    if (typeof current === 'object' && current !== null) {
      current = (current as Record<string, unknown>)[key]
    } else {
      return null
    }
  }
  return current
}

function assembleData(
  structureId: string,
  node: DataNode,
  timeSeriesDataMap: Map<string, SourceTimeSeriesData>,
  sources: DataSourceConfig[],
  settings: CollectionSettings,
  previousData: unknown,
  nodePath: string[] = []
): unknown {
  // 필드 노드: 실제 데이터 추출
  if (node.type === 'field' && node.sourceId && node.fieldKey) {
    const tsData = timeSeriesDataMap.get(node.sourceId)
    if (!tsData) return null

    // 축적 모드 체크
    const rule = settings?.accumulationRules?.find(r => r.nodeId === node.id)

    if (rule?.mode === 'accumulate') {
      // 이전 데이터에서 해당 경로의 값 가져오기
      const previousValue = getValueAtPath(previousData, nodePath)

      // 이전 값이 배열이면 새 값 추가, 아니면 새 배열 시작
      let accumulated: unknown[]
      if (Array.isArray(previousValue)) {
        accumulated = [...previousValue]
      } else {
        accumulated = []
      }

      // 기간 내 모든 레코드에서 값 추출하여 추가 (시간순 정렬됨)
      for (const record of tsData.periodRecords) {
        const fieldData = record.fields[node.fieldKey!]
        if (fieldData) {
          // label, status, event 타입은 text 사용, 그 외는 value 사용
          const val = (fieldData.type === 'label' || fieldData.type === 'status' || fieldData.type === 'event')
            ? fieldData.text
            : fieldData.value
          if (val !== null && val !== undefined) {
            accumulated.push(val)
          }
        }
      }

      // maxItems 제한 적용
      const maxItems = rule.maxItems || 30
      while (accumulated.length > maxItems) {
        accumulated.shift()
      }

      return accumulated
    }

    // latest 모드: 최신 값 1개만 반환 (배열로 감싸기)
    if (tsData.latestRecord) {
      const fieldData = tsData.latestRecord.fields[node.fieldKey!]
      if (fieldData) {
        // label, status, event 타입은 text 사용, 그 외는 value 사용
        const val = (fieldData.type === 'label' || fieldData.type === 'status' || fieldData.type === 'event')
          ? fieldData.text
          : fieldData.value
        if (val !== null && val !== undefined) {
          return [val]
        }
      }
    }

    return null
  }

  // 배열 노드: 자식들을 배열로
  if (node.type === 'array' && node.children) {
    return node.children.map((child, index) =>
      assembleData(structureId, child, timeSeriesDataMap, sources, settings, previousData, [...nodePath, String(index)])
    )
  }

  // 객체 노드: 자식들을 객체로
  if (node.type === 'object' && node.children) {
    const obj: Record<string, unknown> = {}
    for (const child of node.children) {
      obj[child.name] = assembleData(structureId, child, timeSeriesDataMap, sources, settings, previousData, [...nodePath, child.name])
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
  // pg_cron이 1분 간격으로 호출하므로 5초 여유를 둠 (drift 방지, 최소 수집간격 10초 고려)
  if (!forceCollect && structure.last_collected_at) {
    const lastCollected = new Date(structure.last_collected_at)
    const now = new Date()
    const intervalMs = (settings?.triggerInterval || 300) * 1000
    const bufferMs = 5 * 1000 // 5초 여유

    if (now.getTime() - lastCollected.getTime() < (intervalMs - bufferMs)) {
      return {
        success: true,
        message: `아직 수집 주기 전입니다 (${Math.ceil((intervalMs - (now.getTime() - lastCollected.getTime())) / 1000)}초 남음)`
      }
    }
  }

  // 각 소스에서 entity_time_series 데이터 가져오기
  const timeSeriesDataMap: Map<string, SourceTimeSeriesData> = new Map()
  const structureSources = sources.filter(s => structure.source_ids?.includes(s.id))

  // 마지막 수집 시간 (없으면 5분 전)
  const lastCollectedAt = structure.last_collected_at
    ? new Date(structure.last_collected_at)
    : new Date(Date.now() - (settings?.triggerInterval || 300) * 1000)

  for (const source of structureSources) {
    try {
      // 1. 최신 레코드 1개 조회 (latest 모드용)
      const { data: latestRecords, error: latestError } = await supabase
        .from('entity_time_series')
        .select('*')
        .eq('source_id', source.id)
        .order('timestamp', { ascending: false })
        .limit(1)

      if (latestError) {
        console.error(`소스 ${source.name} 최신 데이터 조회 실패:`, latestError)
        continue
      }

      // 2. 기간 내 모든 레코드 조회 (accumulate 모드용)
      const { data: periodRecords, error: periodError } = await supabase
        .from('entity_time_series')
        .select('*')
        .eq('source_id', source.id)
        .gt('timestamp', lastCollectedAt.toISOString())
        .order('timestamp', { ascending: true }) // 시간순 정렬 (오래된 것 먼저)

      if (periodError) {
        console.error(`소스 ${source.name} 기간 데이터 조회 실패:`, periodError)
        continue
      }

      timeSeriesDataMap.set(source.id, {
        latestRecord: (latestRecords && latestRecords.length > 0) ? latestRecords[0] as TimeSeriesRecord : null,
        periodRecords: (periodRecords || []) as TimeSeriesRecord[]
      })

      console.log(`소스 ${source.name}: 최신 ${latestRecords?.length || 0}개, 기간 내 ${periodRecords?.length || 0}개 레코드`)
    } catch (fetchError) {
      console.error(`소스 ${source.name} 데이터 가져오기 실패:`, fetchError)
    }
  }

  if (timeSeriesDataMap.size === 0) {
    return {
      success: false,
      message: '모든 소스에서 데이터를 가져올 수 없음'
    }
  }

  // 축적 모드를 위해 이전 데이터 조회
  let previousData: unknown = null
  if (settings?.accumulationRules?.some(r => r.mode === 'accumulate')) {
    const { data: previousRecords } = await supabase
      .from('assembled_data')
      .select('data')
      .eq('structure_id', structure.id)
      .order('collected_at', { ascending: false })
      .limit(1)

    previousData = previousRecords?.[0]?.data || null
  }

  // 데이터 조립
  const assembledData = assembleData(
    structure.id,
    structure.root_node,
    timeSeriesDataMap,
    structureSources,
    settings,
    previousData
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
