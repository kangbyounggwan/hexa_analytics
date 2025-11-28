// Supabase Edge Function: MCP (Model Context Protocol) Chat Proxy
// Claude API를 도구(Tools)와 함께 호출하여 데이터베이스 조회, 분석 등을 수행

/// <reference types="https://esm.sh/@supabase/functions-js/src/edge-runtime.d.ts" />

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const CLAUDE_API_URL = 'https://api.anthropic.com/v1/messages'

// ============================================
// MCP 도구 정의
// ============================================
const MCP_TOOLS = [
  {
    name: 'query_data_sources',
    description: '연결된 데이터 소스 목록을 조회합니다. 사용자가 어떤 데이터를 가지고 있는지 확인할 때 사용합니다.',
    input_schema: {
      type: 'object',
      properties: {
        include_inactive: {
          type: 'boolean',
          description: '비활성화된 데이터 소스도 포함할지 여부 (기본: false)'
        }
      },
      required: []
    }
  },
  {
    name: 'query_collected_data',
    description: '수집된 데이터를 조회합니다. 특정 데이터 소스의 최근 데이터나 특정 기간의 데이터를 가져올 때 사용합니다.',
    input_schema: {
      type: 'object',
      properties: {
        data_source_id: {
          type: 'string',
          description: '데이터 소스 ID (UUID)'
        },
        data_source_name: {
          type: 'string',
          description: '데이터 소스 이름 (ID 대신 사용 가능)'
        },
        limit: {
          type: 'number',
          description: '조회할 데이터 개수 (기본: 100, 최대: 1000)'
        },
        start_date: {
          type: 'string',
          description: '시작 날짜 (ISO 8601 형식, 예: 2024-01-01)'
        },
        end_date: {
          type: 'string',
          description: '종료 날짜 (ISO 8601 형식)'
        },
        order: {
          type: 'string',
          enum: ['asc', 'desc'],
          description: '정렬 순서 (기본: desc - 최신순)'
        }
      },
      required: []
    }
  },
  {
    name: 'analyze_time_series',
    description: '시계열 데이터 분석을 수행합니다. 트렌드, 이상치, 통계 요약 등을 분석합니다.',
    input_schema: {
      type: 'object',
      properties: {
        data_source_id: {
          type: 'string',
          description: '분석할 데이터 소스 ID'
        },
        data_source_name: {
          type: 'string',
          description: '데이터 소스 이름 (ID 대신 사용 가능)'
        },
        analysis_type: {
          type: 'string',
          enum: ['summary', 'trend', 'anomaly', 'correlation'],
          description: '분석 유형: summary(통계요약), trend(추세분석), anomaly(이상치탐지), correlation(상관분석)'
        },
        field: {
          type: 'string',
          description: '분석할 필드명'
        },
        period: {
          type: 'string',
          enum: ['1h', '6h', '24h', '7d', '30d'],
          description: '분석 기간 (기본: 24h)'
        }
      },
      required: ['analysis_type']
    }
  },
  {
    name: 'get_entity_relationships',
    description: '온톨로지에서 엔티티 간의 관계를 조회합니다. 데이터 소스 간의 연결 관계를 파악할 때 사용합니다.',
    input_schema: {
      type: 'object',
      properties: {
        entity_type: {
          type: 'string',
          description: '엔티티 유형 (예: sensor, machine, product)'
        },
        include_mappings: {
          type: 'boolean',
          description: '필드 매핑 정보 포함 여부'
        }
      },
      required: []
    }
  },
  {
    name: 'execute_sql',
    description: '사용자 정의 SQL 쿼리를 실행합니다. 복잡한 분석이나 집계가 필요할 때 사용합니다. SELECT 쿼리만 허용됩니다.',
    input_schema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'SELECT SQL 쿼리 (INSERT, UPDATE, DELETE 불가)'
        }
      },
      required: ['query']
    }
  }
]

// ============================================
// 도구 실행 함수들
// ============================================

async function executeQueryDataSources(
  supabase: any,
  userId: string,
  input: { include_inactive?: boolean }
) {
  let query = supabase
    .from('data_sources')
    .select('id, name, url, method, is_active, last_sync_at, fetch_interval, created_at')
    .eq('user_id', userId)

  if (!input.include_inactive) {
    query = query.eq('is_active', true)
  }

  const { data, error } = await query.order('created_at', { ascending: false })

  if (error) {
    return { error: error.message }
  }

  return {
    count: data.length,
    data_sources: data.map((ds: any) => ({
      id: ds.id,
      name: ds.name,
      url: ds.url,
      method: ds.method,
      is_active: ds.is_active,
      last_sync: ds.last_sync_at,
      fetch_interval_minutes: ds.fetch_interval,
    }))
  }
}

async function executeQueryCollectedData(
  supabase: any,
  userId: string,
  input: {
    data_source_id?: string
    data_source_name?: string
    limit?: number
    start_date?: string
    end_date?: string
    order?: 'asc' | 'desc'
  }
) {
  // 데이터 소스 ID 확인
  let dataSourceId = input.data_source_id

  if (!dataSourceId && input.data_source_name) {
    const { data: ds } = await supabase
      .from('data_sources')
      .select('id')
      .eq('user_id', userId)
      .ilike('name', `%${input.data_source_name}%`)
      .limit(1)
      .single()

    if (ds) {
      dataSourceId = ds.id
    } else {
      return { error: `데이터 소스를 찾을 수 없습니다: ${input.data_source_name}` }
    }
  }

  let query = supabase
    .from('collected_data')
    .select('id, data_source_id, raw_data, collected_at')
    .eq('user_id', userId)

  if (dataSourceId) {
    query = query.eq('data_source_id', dataSourceId)
  }

  if (input.start_date) {
    query = query.gte('collected_at', input.start_date)
  }

  if (input.end_date) {
    query = query.lte('collected_at', input.end_date)
  }

  const limit = Math.min(input.limit || 100, 1000)
  query = query.order('collected_at', { ascending: input.order === 'asc' }).limit(limit)

  const { data, error } = await query

  if (error) {
    return { error: error.message }
  }

  return {
    count: data.length,
    records: data.map((r: any) => ({
      id: r.id,
      collected_at: r.collected_at,
      data: r.raw_data
    }))
  }
}

async function executeAnalyzeTimeSeries(
  supabase: any,
  userId: string,
  input: {
    data_source_id?: string
    data_source_name?: string
    analysis_type: 'summary' | 'trend' | 'anomaly' | 'correlation'
    field?: string
    period?: string
  }
) {
  // 기간 계산
  const periodHours: Record<string, number> = {
    '1h': 1,
    '6h': 6,
    '24h': 24,
    '7d': 168,
    '30d': 720
  }
  const hours = periodHours[input.period || '24h'] || 24
  const startDate = new Date(Date.now() - hours * 60 * 60 * 1000).toISOString()

  // 데이터 소스 ID 확인
  let dataSourceId = input.data_source_id

  if (!dataSourceId && input.data_source_name) {
    const { data: ds } = await supabase
      .from('data_sources')
      .select('id')
      .eq('user_id', userId)
      .ilike('name', `%${input.data_source_name}%`)
      .limit(1)
      .single()

    if (ds) {
      dataSourceId = ds.id
    }
  }

  // 데이터 조회
  let query = supabase
    .from('collected_data')
    .select('raw_data, collected_at')
    .eq('user_id', userId)
    .gte('collected_at', startDate)
    .order('collected_at', { ascending: true })

  if (dataSourceId) {
    query = query.eq('data_source_id', dataSourceId)
  }

  const { data, error } = await query.limit(500)

  if (error) {
    return { error: error.message }
  }

  if (!data || data.length === 0) {
    return { error: '분석할 데이터가 없습니다.' }
  }

  // 분석 수행
  const values: number[] = []
  const timestamps: string[] = []

  for (const record of data) {
    timestamps.push(record.collected_at)
    if (input.field && record.raw_data) {
      const value = getNestedValue(record.raw_data, input.field)
      if (typeof value === 'number') {
        values.push(value)
      }
    }
  }

  switch (input.analysis_type) {
    case 'summary':
      if (values.length === 0) {
        return {
          analysis_type: 'summary',
          period: input.period || '24h',
          total_records: data.length,
          time_range: {
            start: timestamps[0],
            end: timestamps[timestamps.length - 1]
          },
          note: input.field ? `필드 '${input.field}'에서 숫자 값을 찾을 수 없습니다.` : '분석할 필드를 지정해주세요.'
        }
      }
      return {
        analysis_type: 'summary',
        field: input.field,
        period: input.period || '24h',
        statistics: {
          count: values.length,
          min: Math.min(...values),
          max: Math.max(...values),
          mean: values.reduce((a, b) => a + b, 0) / values.length,
          sum: values.reduce((a, b) => a + b, 0)
        },
        time_range: {
          start: timestamps[0],
          end: timestamps[timestamps.length - 1]
        }
      }

    case 'trend':
      return {
        analysis_type: 'trend',
        field: input.field,
        period: input.period || '24h',
        total_records: data.length,
        trend: values.length >= 2
          ? (values[values.length - 1] > values[0] ? 'increasing' : 'decreasing')
          : 'insufficient_data',
        change_percent: values.length >= 2
          ? ((values[values.length - 1] - values[0]) / values[0] * 100).toFixed(2) + '%'
          : null,
        time_range: {
          start: timestamps[0],
          end: timestamps[timestamps.length - 1]
        }
      }

    case 'anomaly':
      if (values.length < 10) {
        return { error: '이상치 탐지를 위해 최소 10개 이상의 데이터가 필요합니다.' }
      }
      const mean = values.reduce((a, b) => a + b, 0) / values.length
      const std = Math.sqrt(values.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / values.length)
      const anomalies = values
        .map((v, i) => ({ value: v, index: i, zscore: (v - mean) / std }))
        .filter(item => Math.abs(item.zscore) > 2)

      return {
        analysis_type: 'anomaly',
        field: input.field,
        period: input.period || '24h',
        total_records: values.length,
        anomaly_count: anomalies.length,
        anomalies: anomalies.slice(0, 10).map(a => ({
          value: a.value,
          timestamp: timestamps[a.index],
          zscore: a.zscore.toFixed(2)
        })),
        threshold: '|z-score| > 2'
      }

    case 'correlation':
      return {
        analysis_type: 'correlation',
        note: '상관분석을 위해서는 두 개 이상의 필드가 필요합니다. 현재는 단일 필드 분석만 지원합니다.',
        total_records: data.length
      }

    default:
      return { error: '지원하지 않는 분석 유형입니다.' }
  }
}

async function executeGetEntityRelationships(
  supabase: any,
  userId: string,
  input: { entity_type?: string; include_mappings?: boolean }
) {
  let query = supabase
    .from('ontology_entities')
    .select(`
      id, name, entity_type, data_source_id,
      ontology_relationships!ontology_relationships_source_entity_id_fkey(
        id, relationship_type, target_entity_id
      )
    `)
    .eq('user_id', userId)

  if (input.entity_type) {
    query = query.eq('entity_type', input.entity_type)
  }

  const { data, error } = await query.limit(50)

  if (error) {
    return { error: error.message }
  }

  return {
    count: data?.length || 0,
    entities: data?.map((e: any) => ({
      id: e.id,
      name: e.name,
      type: e.entity_type,
      data_source_id: e.data_source_id,
      relationships: e.ontology_relationships || []
    })) || []
  }
}

async function executeSQL(
  supabase: any,
  userId: string,
  input: { query: string }
) {
  const query = input.query.trim().toLowerCase()

  // SELECT만 허용
  if (!query.startsWith('select')) {
    return { error: 'SELECT 쿼리만 허용됩니다.' }
  }

  // 위험한 키워드 차단
  const forbidden = ['insert', 'update', 'delete', 'drop', 'truncate', 'alter', 'create', 'grant', 'revoke']
  for (const word of forbidden) {
    if (query.includes(word)) {
      return { error: `'${word}' 키워드는 허용되지 않습니다.` }
    }
  }

  try {
    const { data, error } = await supabase.rpc('execute_readonly_query', {
      query_text: input.query,
      p_user_id: userId
    })

    if (error) {
      return { error: error.message }
    }

    return { results: data }
  } catch (e: any) {
    return { error: `SQL 실행 오류: ${e.message}` }
  }
}

// 중첩 객체에서 값 가져오기
function getNestedValue(obj: any, path: string): any {
  return path.split('.').reduce((current, key) => current?.[key], obj)
}

// ============================================
// 도구 실행 라우터
// ============================================

async function executeTool(
  toolName: string,
  toolInput: any,
  supabase: any,
  userId: string
): Promise<any> {
  switch (toolName) {
    case 'query_data_sources':
      return executeQueryDataSources(supabase, userId, toolInput)

    case 'query_collected_data':
      return executeQueryCollectedData(supabase, userId, toolInput)

    case 'analyze_time_series':
      return executeAnalyzeTimeSeries(supabase, userId, toolInput)

    case 'get_entity_relationships':
      return executeGetEntityRelationships(supabase, userId, toolInput)

    case 'execute_sql':
      return executeSQL(supabase, userId, toolInput)

    default:
      return { error: `알 수 없는 도구: ${toolName}` }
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
    const { messages, model, claudeApiKey, stream } = await req.json()

    // Supabase 클라이언트 생성
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const supabase = createClient(supabaseUrl, supabaseKey)

    // 사용자 인증 확인
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: '인증이 필요합니다.' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const token = authHeader.replace('Bearer ', '')
    const { data: { user }, error: authError } = await supabase.auth.getUser(token)

    if (authError || !user) {
      return new Response(
        JSON.stringify({ error: '유효하지 않은 인증입니다.' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const userId = user.id

    // 시스템 프롬프트
    const systemPrompt = `당신은 Factory AX 데이터 분석 AI 어시스턴트입니다.
사용자의 데이터 소스와 수집된 데이터를 분석하여 인사이트를 제공합니다.

사용 가능한 도구:
1. query_data_sources: 연결된 데이터 소스 목록 조회
2. query_collected_data: 수집된 데이터 조회
3. analyze_time_series: 시계열 데이터 분석 (통계, 트렌드, 이상치)
4. get_entity_relationships: 온톨로지 엔티티 관계 조회
5. execute_sql: 사용자 정의 SQL 쿼리 (SELECT만)

항상 한국어로 응답하세요. 데이터 분석 결과는 명확하고 이해하기 쉽게 설명해주세요.`

    // Claude API 호출 (도구 포함)
    let claudeMessages = messages
    let finalResponse = null
    let iterations = 0
    const maxIterations = 5 // 도구 호출 최대 반복 횟수

    while (iterations < maxIterations) {
      iterations++

      const claudeResponse = await fetch(CLAUDE_API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': claudeApiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: model || 'claude-sonnet-4-20250514',
          max_tokens: 4096,
          system: systemPrompt,
          tools: MCP_TOOLS,
          messages: claudeMessages,
        }),
      })

      if (!claudeResponse.ok) {
        const errorData = await claudeResponse.json().catch(() => ({}))
        throw new Error(errorData.error?.message || `Claude API 오류: ${claudeResponse.status}`)
      }

      const result = await claudeResponse.json()

      // 도구 사용 요청 확인
      if (result.stop_reason === 'tool_use') {
        const toolUseBlocks = result.content.filter((c: any) => c.type === 'tool_use')

        // 도구 실행 결과 수집
        const toolResults = []

        for (const toolUse of toolUseBlocks) {
          console.log(`[MCP] Executing tool: ${toolUse.name}`, toolUse.input)

          const toolResult = await executeTool(toolUse.name, toolUse.input, supabase, userId)

          toolResults.push({
            type: 'tool_result',
            tool_use_id: toolUse.id,
            content: JSON.stringify(toolResult, null, 2)
          })
        }

        // 메시지에 assistant 응답과 도구 결과 추가
        claudeMessages = [
          ...claudeMessages,
          { role: 'assistant', content: result.content },
          { role: 'user', content: toolResults }
        ]

        continue // 다음 반복에서 Claude 재호출
      }

      // 도구 사용 없이 완료
      finalResponse = result
      break
    }

    if (!finalResponse) {
      throw new Error('최대 도구 호출 횟수를 초과했습니다.')
    }

    // 텍스트 응답 추출
    const textContent = finalResponse.content.find((c: any) => c.type === 'text')
    const responseText = textContent?.text || ''

    return new Response(
      JSON.stringify({
        id: finalResponse.id,
        model: finalResponse.model,
        content: responseText,
        stop_reason: finalResponse.stop_reason,
        usage: finalResponse.usage
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )

  } catch (error: any) {
    console.error('[MCP Error]', error)
    return new Response(
      JSON.stringify({ error: error.message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})

