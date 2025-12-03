import { useState, useEffect } from 'react';
import { Key, Plus, Trash2, Copy, Eye, EyeOff, CheckCircle, LogIn } from 'lucide-react';
import { useAuth } from '../App';

interface ApiKey {
  id: string;
  name: string;
  key: string;
  createdAt: string;
  lastUsed?: string;
}

export default function DeveloperPage() {
  const { user, showLoginModal } = useAuth();

  useEffect(() => {
    if (!user) {
      showLoginModal();
    }
  }, [user, showLoginModal]);

  const [apiKeys, setApiKeys] = useState<ApiKey[]>(() => {
    const saved = localStorage.getItem('api-keys');
    return saved ? JSON.parse(saved) : [];
  });
  const [showForm, setShowForm] = useState(false);
  const [keyName, setKeyName] = useState('');
  const [visibleKeys, setVisibleKeys] = useState<Set<string>>(new Set());
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const generateApiKey = () => {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    const prefix = 'ts_';
    let key = prefix;
    for (let i = 0; i < 32; i++) {
      key += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return key;
  };

  const handleCreateKey = () => {
    if (!keyName.trim()) return;

    const newKey: ApiKey = {
      id: crypto.randomUUID(),
      name: keyName,
      key: generateApiKey(),
      createdAt: new Date().toISOString(),
    };

    const updatedKeys = [...apiKeys, newKey];
    setApiKeys(updatedKeys);
    localStorage.setItem('api-keys', JSON.stringify(updatedKeys));
    setKeyName('');
    setShowForm(false);

    // 새로 생성된 키는 자동으로 보이게
    setVisibleKeys(prev => new Set(prev).add(newKey.id));
  };

  const handleDeleteKey = (id: string) => {
    if (!confirm('이 API 키를 삭제하시겠습니까? 이 작업은 되돌릴 수 없습니다.')) return;

    const updatedKeys = apiKeys.filter(k => k.id !== id);
    setApiKeys(updatedKeys);
    localStorage.setItem('api-keys', JSON.stringify(updatedKeys));
  };

  const toggleKeyVisibility = (id: string) => {
    setVisibleKeys(prev => {
      const newSet = new Set(prev);
      if (newSet.has(id)) {
        newSet.delete(id);
      } else {
        newSet.add(id);
      }
      return newSet;
    });
  };

  const copyToClipboard = async (key: string, id: string) => {
    await navigator.clipboard.writeText(key);
    setCopiedKey(id);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const maskKey = (key: string) => {
    return key.substring(0, 6) + '•'.repeat(20) + key.substring(key.length - 4);
  };

  if (!user) {
    return (
      <div className="page">
        <div className="login-required-state">
          <LogIn size={64} strokeWidth={1.5} />
          <h2>로그인이 필요합니다</h2>
          <p>개발자 도구를 사용하려면 먼저 로그인해 주세요.</p>
          <button className="btn btn-primary btn-lg" onClick={showLoginModal}>
            <LogIn size={20} />
            로그인하기
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>개발자 도구</h1>
          <p>외부 서비스 연동을 위한 API 키를 관리하세요</p>
        </div>
        <button className="btn btn-primary" onClick={() => setShowForm(true)}>
          <Plus size={20} />
          <span>새 API 키 생성</span>
        </button>
      </header>

      {showForm && (
        <div className="modal-overlay" onClick={() => setShowForm(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>새 API 키 생성</h2>
            </div>
            <div className="form-group">
              <label htmlFor="key-name">키 이름</label>
              <input
                id="key-name"
                type="text"
                value={keyName}
                onChange={e => setKeyName(e.target.value)}
                placeholder="예: Production Server, Test Environment"
                autoFocus
                className="form-input"
              />
              <p className="form-hint">키의 용도를 식별할 수 있는 이름을 입력해주세요.</p>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setShowForm(false)}>
                취소
              </button>
              <button
                className="btn btn-primary"
                onClick={handleCreateKey}
                disabled={!keyName.trim()}
              >
                생성하기
              </button>
            </div>
          </div>
        </div>
      )}

      <section className="api-keys-section card">
        <div className="section-header">
          <h2>API 키 목록</h2>
          <span className="badge-count">{apiKeys.length} Keys</span>
        </div>

        {apiKeys.length === 0 ? (
          <div className="empty-state small">
            <Key size={40} className="text-muted" />
            <h3>등록된 API 키가 없습니다</h3>
            <p>새 API 키를 생성하여 연동을 시작하세요.</p>
          </div>
        ) : (
          <div className="api-keys-list">
            {apiKeys.map(apiKey => (
              <div key={apiKey.id} className="api-key-card">
                <div className="api-key-header">
                  <div className="api-key-info">
                    <div className="key-icon-wrapper">
                      <Key size={18} />
                    </div>
                    <div>
                      <h3>{apiKey.name}</h3>
                      <span className="api-key-date">
                        생성일: {new Date(apiKey.createdAt).toLocaleDateString('ko-KR')}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="api-key-value-box">
                  <code className="key-code">
                    {visibleKeys.has(apiKey.id) ? apiKey.key : maskKey(apiKey.key)}
                  </code>
                  <div className="key-actions">
                    <button
                      className="btn-icon"
                      onClick={() => toggleKeyVisibility(apiKey.id)}
                      title={visibleKeys.has(apiKey.id) ? '숨기기' : '보기'}
                    >
                      {visibleKeys.has(apiKey.id) ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                    <button
                      className="btn-icon"
                      onClick={() => copyToClipboard(apiKey.key, apiKey.id)}
                      title="복사"
                    >
                      {copiedKey === apiKey.id ? (
                        <CheckCircle size={16} className="text-success" />
                      ) : (
                        <Copy size={16} />
                      )}
                    </button>
                    <div className="divider-vertical" />
                    <button
                      className="btn-icon danger"
                      onClick={() => handleDeleteKey(apiKey.id)}
                      title="삭제"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="info-section">
        <h2>연동 가이드</h2>
        <div className="info-grid">
          <div className="info-card">
            <h4>인증 방식</h4>
            <p>HTTP 요청 헤더에 API 키를 포함하여 전송합니다.</p>
            <div className="code-block">
              Authorization: Bearer ts_xxxxx...
            </div>
          </div>
          <div className="info-card">
            <h4>cURL 예시</h4>
            <p>터미널에서 데이터를 조회하는 방법입니다.</p>
            <div className="code-block">
              curl -H "Authorization: Bearer KEY" \<br/>
              &nbsp;&nbsp;https://api.example.com/data
            </div>
          </div>
          <div className="info-card warning">
            <h4>보안 주의사항</h4>
            <ul className="security-tips">
              <li>API 키는 비밀번호처럼 취급해주세요.</li>
              <li>클라이언트 코드(브라우저)에 키를 노출하지 마세요.</li>
              <li>주기적으로 키를 교체(Rotation)하는 것이 좋습니다.</li>
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
}
