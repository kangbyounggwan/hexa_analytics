import { useState, useEffect, useRef } from 'react';
import { Plus, Trash2, RefreshCw, AlertCircle } from 'lucide-react';
import type { DataSourceConfig } from '../types';
import './DataSourceConfigForm.css';

interface DataSourceConfigFormProps {
  initialData?: Partial<DataSourceConfig>;
  onSubmit: (config: Omit<DataSourceConfig, 'id'>) => void;
  onCancel: () => void;
  onTest: (config: Omit<DataSourceConfig, 'id'>) => Promise<void>;
  isTesting?: boolean;
  testResult?: { success: boolean; message: string; rawData?: unknown; data?: unknown } | null;
  onDirtyChange?: (isDirty: boolean) => void;
}

const defaultConfig: Omit<DataSourceConfig, 'id'> = {
  name: '',
  url: '',
  method: 'GET',
  headers: {},
  authType: 'none',
  authValue: '',
  dataPath: '',
  timestampField: 'timestamp',
  valueField: '', // 분석 필드 선택에서 설정
  valueMappings: [], // 분석 필드 선택에서 설정
  analysisFields: [],
  interval: 60,
  isActive: false,
  useCurrentTime: true,
  status: 'disconnected',
};

export default function DataSourceConfigForm({
  initialData,
  onSubmit,
  onCancel,
  onTest,
  isTesting = false,
  testResult,
  onDirtyChange
}: DataSourceConfigFormProps) {
  const [formData, setFormData] = useState<Omit<DataSourceConfig, 'id'>>(defaultConfig);
  const [customHeaders, setCustomHeaders] = useState<{ key: string; value: string }[]>([]);

  // 초기 상태 저장을 위한 ref
  const initialStateRef = useRef<{
    formData: Omit<DataSourceConfig, 'id'>;
    customHeaders: { key: string; value: string }[];
  }>({
    formData: defaultConfig,
    customHeaders: []
  });

  // 초기 데이터 로드
  useEffect(() => {
    if (initialData) {
      // initialData에 없는 필드는 defaultConfig 값을 사용하도록 병합
      const loadedFormData = { ...defaultConfig, ...initialData };
      setFormData(loadedFormData);

      let loadedHeaders: { key: string; value: string }[] = [];
      if (initialData.headers) {
        loadedHeaders = Object.entries(initialData.headers).map(([key, value]) => ({ key, value }));
        setCustomHeaders(loadedHeaders);
      } else {
        setCustomHeaders([]);
      }

      initialStateRef.current = {
        formData: loadedFormData,
        customHeaders: loadedHeaders
      };
    } else {
      // 초기 데이터가 없으면(추가 모드) 초기화
      setFormData(defaultConfig);
      setCustomHeaders([]);

      initialStateRef.current = {
        formData: defaultConfig,
        customHeaders: []
      };
    }
  }, [initialData]);

  // 변경 감지
  useEffect(() => {
    if (!onDirtyChange) return;

    const { headers: _1, valueMappings: _2, ...cleanFormData } = formData;
    const { headers: _3, valueMappings: _4, ...cleanInitialFormData } = initialStateRef.current.formData;

    const isFormDataDirty = JSON.stringify(cleanFormData) !== JSON.stringify(cleanInitialFormData);
    const isHeadersDirty = JSON.stringify(customHeaders) !== JSON.stringify(initialStateRef.current.customHeaders);

    const isDirty = isFormDataDirty || isHeadersDirty;
    onDirtyChange(isDirty);
  }, [formData, customHeaders, onDirtyChange]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const headersObj: Record<string, string> = {};
    customHeaders.forEach(({ key, value }) => {
      if (key && value) headersObj[key] = value;
    });

    const config = {
      ...formData,
      headers: headersObj,
    };

    onSubmit(config);
  };

  const handleTestClick = () => {
    const headersObj: Record<string, string> = {};
    customHeaders.forEach(({ key, value }) => {
      if (key && value) headersObj[key] = value;
    });

    onTest({
      ...formData,
      headers: headersObj,
    });
  };

  return (
    <form onSubmit={handleSubmit} className="config-form">
      {/* 기본 정보 */}
      <div className="form-section">
        <h3>기본 정보</h3>
        <div className="form-group">
          <label htmlFor="name">이름 *</label>
          <input
            id="name"
            type="text"
            value={formData.name}
            onChange={(e) => setFormData({ ...formData, name: e.target.value })}
            placeholder="데이터 소스 이름 (예: 생산 라인 1번 센서)"
            required
          />
        </div>

        <div className="form-row method-url-row">
          <div className="form-group">
            <label htmlFor="method">HTTP 메소드</label>
            <select
              id="method"
              value={formData.method}
              onChange={(e) => setFormData({ ...formData, method: e.target.value as 'GET' | 'POST' })}
            >
              <option value="GET">GET</option>
              <option value="POST">POST</option>
            </select>
          </div>
          <div className="form-group">
            <label htmlFor="url">API URL *</label>
            <input
              id="url"
              type="url"
              value={formData.url}
              onChange={(e) => setFormData({ ...formData, url: e.target.value })}
              placeholder="https://api.example.com/data"
              required
            />
          </div>
        </div>
      </div>

      {/* 인증 설정 */}
      <div className="form-section">
        <h3>인증 설정</h3>
        <div className="form-row">
          <div className="form-group" style={{ flex: 1 }}>
            <label htmlFor="authType">인증 방식</label>
            <select
              id="authType"
              value={formData.authType}
              onChange={(e) => setFormData({ ...formData, authType: e.target.value as any })}
            >
              <option value="none">없음</option>
              <option value="bearer">Bearer Token</option>
              <option value="apiKey">API Key</option>
              <option value="basic">Basic Auth</option>
            </select>
          </div>
          {formData.authType !== 'none' && (
            <div className="form-group" style={{ flex: 2 }}>
              <label htmlFor="authValue">
                {formData.authType === 'bearer' && 'Token 값'}
                {formData.authType === 'apiKey' && 'API Key 값'}
                {formData.authType === 'basic' && 'username:password'}
              </label>
              <input
                id="authValue"
                type="password"
                value={formData.authValue}
                onChange={(e) => setFormData({ ...formData, authValue: e.target.value })}
                placeholder={formData.authType === 'basic' ? 'user:pass' : '인증 정보 입력'}
              />
            </div>
          )}
        </div>
      </div>

      {/* 커스텀 헤더 */}
      <div className="form-section">
        <h3>커스텀 헤더</h3>
        {customHeaders.map((header, idx) => (
          <div key={idx} className="dynamic-row">
            <div className="form-group">
              <input
                type="text"
                value={header.key}
                onChange={(e) => {
                  const newHeaders = [...customHeaders];
                  newHeaders[idx].key = e.target.value;
                  setCustomHeaders(newHeaders);
                }}
                placeholder="Header Name"
              />
            </div>
            <div className="form-group">
              <input
                type="text"
                value={header.value}
                onChange={(e) => {
                  const newHeaders = [...customHeaders];
                  newHeaders[idx].value = e.target.value;
                  setCustomHeaders(newHeaders);
                }}
                placeholder="Header Value"
              />
            </div>
            <button
              type="button"
              className="btn-icon-danger"
              onClick={() => setCustomHeaders(customHeaders.filter((_, i) => i !== idx))}
              title="삭제"
            >
              <Trash2 size={18} />
            </button>
          </div>
        ))}
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => setCustomHeaders([...customHeaders, { key: '', value: '' }])}
        >
          <Plus size={16} /> 헤더 추가
        </button>
      </div>

      {/* POST Body */}
      {formData.method === 'POST' && (
        <div className="form-section">
          <h3>Request Body (JSON)</h3>
          <div className="form-group">
            <textarea
              value={formData.body || ''}
              onChange={(e) => setFormData({ ...formData, body: e.target.value })}
              placeholder='{"query": "...", "params": {}}'
              rows={4}
            />
          </div>
        </div>
      )}

      {/* 데이터 매핑 */}
      <div className="form-section">
        <h3>데이터 매핑</h3>
        <div className="form-group">
          <label htmlFor="dataPath">데이터 경로</label>
          <input
            id="dataPath"
            type="text"
            value={formData.dataPath}
            onChange={(e) => setFormData({ ...formData, dataPath: e.target.value })}
            placeholder="예: data.items, results (비워두면 루트)"
          />
          <p className="form-hint">JSON 응답에서 배열 데이터가 위치한 경로입니다.</p>
        </div>
        <div className="form-group">
          <label htmlFor="timestampField">타임스탬프 필드</label>
          <input
            id="timestampField"
            type="text"
            value={formData.timestampField}
            onChange={(e) => setFormData({ ...formData, timestampField: e.target.value })}
            placeholder="timestamp"
          />
          <p className="form-hint">데이터 저장 후 '분석 필드 선택'에서 값 필드와 매핑을 설정하세요.</p>
        </div>
      </div>

      {/* 스케줄 설정 */}
      <div className="form-section">
        <h3>스케줄 설정</h3>
        <div className="form-group">
          <label htmlFor="interval">요청 간격 (초)</label>
          <input
            id="interval"
            type="number"
            min="10"
            value={formData.interval}
            onChange={(e) => setFormData({ ...formData, interval: parseInt(e.target.value) || 60 })}
          />
          <p className="form-hint">최소 10초, 권장 60초 이상</p>
        </div>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={formData.useCurrentTime}
            onChange={(e) => setFormData({ ...formData, useCurrentTime: e.target.checked })}
          />
          <div className="checkbox-text">
            <span className="checkbox-title">실시간 수집 모드</span>
            <span className="form-hint" style={{ margin: 0 }}>
              활성화: 매 수집 시점의 시간으로 데이터 누적 (상태 모니터링용)<br/>
              비활성화: API 응답의 타임스탬프 필드 사용 (히스토리 데이터용)
            </span>
          </div>
        </label>
      </div>

      {/* 테스트 결과 */}
      {testResult && (
        <div className={`test-result ${testResult.success ? 'success' : 'error'}`}>
          <div className="test-result-header">
            {testResult.success ? '✓' : <AlertCircle size={16} />}
            {testResult.message}
          </div>
          
          {testResult.rawData !== undefined && (
             <div>
               <div className="test-preview-label">원본 API 응답 (미리보기)</div>
               <pre className="code-block">
                 {JSON.stringify(testResult.rawData, null, 2)}
               </pre>
             </div>
           )}
           
          {testResult.data !== undefined && (
            <div>
              <div className="test-preview-label">Preview Data</div>
              <pre className="code-block">
                {JSON.stringify(testResult.data, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}

      {/* 하단 버튼 */}
      <div className="form-actions">
        <button type="button" className="btn btn-secondary" onClick={onCancel}>
          취소
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={handleTestClick}
          disabled={!formData.url || isTesting}
        >
          <RefreshCw size={16} className={isTesting ? 'spinning' : ''} />
          {isTesting ? '테스트 중...' : '연결 테스트'}
        </button>
        <button type="submit" className="btn btn-primary">
          {initialData && Object.keys(initialData).length > 0 ? '수정' : '추가'}
        </button>
      </div>
    </form>
  );
}
