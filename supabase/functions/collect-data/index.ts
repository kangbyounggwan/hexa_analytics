// Supabase Edge Function: 백그라운드 데이터 수집
// pg_cron에서 1분마다 호출되어 활성화된 데이터소스의 데이터를 수집

/// <reference types="https://esm.sh/@supabase/functions-js/src/edge-runtime.d.ts" />

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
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
  timestamp_field: string | null
  value_field: string | null
  use_current_time: boolean
  value_mappings: Array<{ from: string; to: number; auto?: boolean }>
  analysis_fields: Array<{
    key: string
    type: string
    selected: boolean
    mappingType?: string
    valueMappings?: Array<{ from: string; to: number; auto?: boolean }>
    statusColors?: Record<string, string>
    autoMapping?: { enabled: boolean; strategy: string; startValue?: number; maxMappings?: number }
    isPrimaryKey?: boolean
  }>
  fetch_interval: number
  is_active: boolean
  last_sync_at: string | null
}

// 헤더 빌드
function buildHeaders(config: DataSourceConfig): Record<string, string> {
  const headers: Record<string, string> = { ...config.headers }

  if (config.method === 'POST') {
    headers['Content-Type'] = 'application/json'
  }

  switch (config.auth_type) {
    case 'bearer':
      headers['Authorization'] = `Bearer ${config.auth_config?.token || ''}`
      break
    case 'apiKey':
      headers['X-API-Key'] = config.auth_config?.key || ''
      break
    case 'basic':
      headers['Authorization'] = `Basic ${btoa(config.auth_config?.value || '')}`
      break
  }

  return headers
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

// 필드 값 추출 (중첩 경로 지원)
function getFieldValue(item: Record<string, unknown>, fieldPath: string): unknown {
  const paths = fieldPath.split('.')
  let value: unknown = item

  for (const path of paths) {
    if (value && typeof value === 'object' && path in value) {
      value = (value as Record<string, unknown>)[path]
    } else {
      return undefined
    }
  }

  return value
}

// 값 매핑 적용
function applyValueMapping(value: unknown, mappings: Array<{ from: string; to: number }>): number {
  if (typeof value === 'number') return value
  if (typeof value === 'string' && !isNaN(Number(value))) return Number(value)

  if (typeof value === 'string' && mappings.length > 0) {
    const mapping = mappings.find(m => m.from.toLowerCase() === value.toLowerCase())
    if (mapping) return mapping.to
  }

  return 0
}

// 단일 데이터소스 수집 처리
async function collectDataSource(
  supabase: ReturnType<typeof createClient>,
  source: DataSourceConfig
): Promise<{ success: boolean; message: string; recordsCollected: number }> {
  try {
    const headers = buildHeaders(source)
    const options: RequestInit = {
      method: source.method,
      headers,
    }

    if (source.method === 'POST' && source.body) {
      options.body = source.body
    }

    const response = await fetch(source.url, options)

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`)
    }

    const json = await response.json()
    const fetchTimestamp = new Date().toISOString()
    const dataArray = extractDataArray(json, source.data_path)

    // 자동 매핑 업데이트
    let updatedAnalysisFields = source.analysis_fields || []
    let hasAutoMappingUpdate = false

    if (updatedAnalysisFields.length > 0) {
      updatedAnalysisFields = updatedAnalysisFields.map(field => {
        if (!field.autoMapping?.enabled) return field

        if (field.mappingType === 'text_to_number') {
          const existingMappings = field.valueMappings || []
          const maxMappings = field.autoMapping.maxMappings || 100

          if (existingMappings.length >= maxMappings) return field

          const newMappings = [...existingMappings]
          let addedNew = false

          dataArray.forEach(item => {
            const rawValue = getFieldValue(item as Record<string, unknown>, field.key)
            if (rawValue === undefined || rawValue === null) return

            const strValue = String(rawValue)
            const alreadyMapped = newMappings.some(m => m.from === strValue)

            if (!alreadyMapped && newMappings.length < maxMappings) {
              const nextNumber = (field.autoMapping?.startValue || 0) + newMappings.length
              newMappings.push({ from: strValue, to: nextNumber, auto: true })
              addedNew = true
            }
          })

          if (addedNew) {
            hasAutoMappingUpdate = true
            return { ...field, valueMappings: newMappings }
          }
        }

        if (field.mappingType === 'status') {
          const existingColors = field.statusColors || {}
          const defaultColors = ['#6b7280', '#10b981', '#3b82f6', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899']

          const newColors = { ...existingColors }
          let addedNew = false
          let colorIndex = Object.keys(existingColors).length

          dataArray.forEach(item => {
            const rawValue = getFieldValue(item as Record<string, unknown>, field.key)
            if (rawValue === undefined || rawValue === null) return

            const strValue = String(rawValue)
            if (!(strValue in newColors)) {
              newColors[strValue] = defaultColors[colorIndex % defaultColors.length]
              colorIndex++
              addedNew = true
            }
          })

          if (addedNew) {
            hasAutoMappingUpdate = true
            return { ...field, statusColors: newColors }
          }
        }

        return field
      })
    }

    // 시계열 데이터 추출 및 저장
    const currentTime = new Date().toISOString()
    const selectedFields = updatedAnalysisFields.filter(f => f.selected)
    const primaryKeyField = selectedFields.find(f => f.isPrimaryKey)

    const timeSeriesRows: Array<{
      source_id: string
      user_id: string
      entity_id: string
      entity_field: string
      timestamp: string
      field_name: string
      value: number
      value_text: string | null
    }> = []

    dataArray.forEach((item, index) => {
      const record = item as Record<string, unknown>

      // 타임스탬프 결정
      let timestamp: string
      if (source.use_current_time) {
        // 현재 시간 그대로 사용 (초 단위까지 저장)
        // fetch_interval에 맞춰 pg_cron이 호출되므로 중복 가능성 낮음
        const time = new Date(currentTime)
        time.setMilliseconds(index) // 밀리초만 인덱스로 설정하여 동일 시간대 레코드 구분
        timestamp = time.toISOString()
      } else {
        timestamp = String(getFieldValue(record, source.timestamp_field || '') || currentTime)
      }

      // 프라이머리 키 값
      const pkValue = primaryKeyField ? getFieldValue(record, primaryKeyField.key) : null
      const primaryKeyValue = (pkValue !== null && pkValue !== undefined && pkValue !== '')
        ? String(pkValue)
        : `entity_${index}`

      // 분석 필드가 없으면 레거시 모드
      if (selectedFields.length === 0 && source.value_field) {
        const rawValue = getFieldValue(record, source.value_field)
        const value = applyValueMapping(rawValue, source.value_mappings || [])

        timeSeriesRows.push({
          source_id: source.id,
          user_id: source.user_id,
          entity_id: String(index),  // 레거시 모드: 인덱스를 entity_id로 사용
          entity_field: '_index',
          timestamp,
          field_name: 'value',
          value,
          value_text: rawValue !== undefined ? String(rawValue) : null,
        })
        return
      }

      // 각 필드별로 데이터 변환
      selectedFields.forEach(field => {
        if (field.isPrimaryKey) return

        const rawValue = getFieldValue(record, field.key)
        if (rawValue === undefined || rawValue === null) return

        let numericValue: number

        switch (field.mappingType) {
          case 'timeseries':
            numericValue = typeof rawValue === 'number' ? rawValue : Number(rawValue) || 0
            break
          case 'text_to_number':
            numericValue = applyValueMapping(rawValue, field.valueMappings || [])
            break
          case 'status':
            if (field.statusColors) {
              const statusKeys = Object.keys(field.statusColors)
              const statusIndex = statusKeys.indexOf(String(rawValue))
              numericValue = statusIndex >= 0 ? statusIndex : statusKeys.length
            } else {
              numericValue = 0
            }
            break
          case 'event':
          case 'label':
            numericValue = 1
            break
          default:
            if (typeof rawValue === 'number') {
              numericValue = rawValue
            } else {
              return
            }
        }

        timeSeriesRows.push({
          source_id: source.id,
          user_id: source.user_id,
          entity_id: primaryKeyValue,
          entity_field: primaryKeyField?.key || '_index',
          timestamp,
          field_name: field.key,
          value: numericValue,
          value_text: String(rawValue),
        })
      })
    })

    // DB에 시계열 데이터 저장 (entity_time_series 테이블)
    if (timeSeriesRows.length > 0) {
      const { error: insertError } = await supabase
        .from('entity_time_series')
        .upsert(timeSeriesRows, {
          onConflict: 'source_id,entity_id,timestamp,field_name',
          ignoreDuplicates: true,
        })

      if (insertError) {
        console.error('시계열 데이터 저장 오류:', insertError)
      }

      // 소스별 entity당 최대 100개 레코드 제한 (오래된 데이터 삭제)
      const MAX_RECORDS_PER_ENTITY = 100
      const uniqueEntities = [...new Set(timeSeriesRows.map(r => r.entity_id))]

      for (const entityId of uniqueEntities) {
        // 해당 entity의 레코드 수 확인
        const { count } = await supabase
          .from('entity_time_series')
          .select('*', { count: 'exact', head: true })
          .eq('source_id', source.id)
          .eq('entity_id', entityId)

        if (count && count > MAX_RECORDS_PER_ENTITY) {
          // 초과분만큼 오래된 레코드 삭제
          const deleteCount = count - MAX_RECORDS_PER_ENTITY

          // 삭제할 레코드의 타임스탬프 조회
          const { data: oldRecords } = await supabase
            .from('entity_time_series')
            .select('id')
            .eq('source_id', source.id)
            .eq('entity_id', entityId)
            .order('timestamp', { ascending: true })
            .limit(deleteCount)

          if (oldRecords && oldRecords.length > 0) {
            const idsToDelete = oldRecords.map(r => r.id)
            await supabase
              .from('entity_time_series')
              .delete()
              .in('id', idsToDelete)

            console.log(`${source.name}/${entityId}: ${deleteCount}개 오래된 레코드 삭제 (${count} -> ${MAX_RECORDS_PER_ENTITY})`)
          }
        }
      }
    }

    // 첫 수집 시에만 원본 응답을 DB에 저장 (표본 1개)
    const { data: existingRaw } = await supabase
      .from('raw_api_responses')
      .select('id')
      .eq('source_id', source.id)
      .limit(1)

    if (!existingRaw || existingRaw.length === 0) {
      await supabase
        .from('raw_api_responses')
        .insert({
          source_id: source.id,
          user_id: source.user_id,
          request_url: source.url,
          request_method: source.method,
          request_headers: headers,
          request_body: source.body || null,
          response_status: response.status,
          response_body: json,
          records_extracted: timeSeriesRows.length,
          fetched_at: fetchTimestamp,
        })
    }

    // 자동 매핑 업데이트
    if (hasAutoMappingUpdate) {
      await supabase
        .from('api_data_sources')
        .update({ analysis_fields: updatedAnalysisFields })
        .eq('id', source.id)
    }

    // 소스 상태 업데이트
    await supabase
      .from('api_data_sources')
      .update({
        status: 'connected',
        last_sync_at: fetchTimestamp,
        last_error: null,
        error_count: 0,
      })
      .eq('id', source.id)

    return {
      success: true,
      message: `${source.name}: ${timeSeriesRows.length}개 데이터 수집 완료`,
      recordsCollected: timeSeriesRows.length,
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : '알 수 없는 오류'

    // 에러 상태 업데이트
    await supabase
      .from('api_data_sources')
      .update({
        status: 'error',
        last_error: errorMessage,
        error_count: supabase.rpc('increment_error_count', { source_id: source.id }),
      })
      .eq('id', source.id)

    return {
      success: false,
      message: `${source.name}: ${errorMessage}`,
      recordsCollected: 0,
    }
  }
}

Deno.serve(async (req) => {
  // CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

    const supabase = createClient(supabaseUrl, supabaseServiceKey)

    // 수집 대상 데이터소스 조회
    // is_active = true AND (last_sync_at IS NULL OR last_sync_at + interval <= NOW())
    const { data: sources, error: fetchError } = await supabase
      .from('api_data_sources')
      .select('*')
      .eq('is_active', true)

    if (fetchError) {
      throw fetchError
    }

    if (!sources || sources.length === 0) {
      return new Response(
        JSON.stringify({ message: '활성화된 데이터소스가 없습니다', collected: 0 }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 수집 주기 확인 후 필터링
    const now = new Date()
    const sourcesToCollect = sources.filter((source: DataSourceConfig) => {
      if (!source.last_sync_at) return true

      const lastSync = new Date(source.last_sync_at)
      const intervalMs = (source.fetch_interval || 60) * 1000
      const nextCollectTime = new Date(lastSync.getTime() + intervalMs)

      return now >= nextCollectTime
    })

    if (sourcesToCollect.length === 0) {
      return new Response(
        JSON.stringify({ message: '수집 대기 중인 데이터소스가 없습니다', collected: 0 }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // 각 데이터소스 수집 실행
    const results = await Promise.allSettled(
      sourcesToCollect.map((source: DataSourceConfig) => collectDataSource(supabase, source))
    )

    const summary = {
      total: sourcesToCollect.length,
      success: 0,
      failed: 0,
      totalRecords: 0,
      details: [] as string[],
    }

    results.forEach((result, index) => {
      if (result.status === 'fulfilled') {
        if (result.value.success) {
          summary.success++
          summary.totalRecords += result.value.recordsCollected
        } else {
          summary.failed++
        }
        summary.details.push(result.value.message)
      } else {
        summary.failed++
        summary.details.push(`${sourcesToCollect[index].name}: ${result.reason}`)
      }
    })

    return new Response(
      JSON.stringify({
        message: `수집 완료: ${summary.success}/${summary.total} 성공, ${summary.totalRecords}개 레코드`,
        ...summary,
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (error) {
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : '알 수 없는 오류' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
