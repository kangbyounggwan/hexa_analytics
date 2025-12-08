import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { Home, Settings, BarChart3, FileText, Code, ChevronDown, ChevronRight, Network, Share2, LogIn, LogOut, User, Archive, Activity, Plug, Layers } from 'lucide-react';
import logoImage from '../assets/logo.png';
import { useAuth } from '../App';

interface NavItem {
  to: string;
  icon: React.ElementType;
  label: string;
  children?: NavItem[];
}

export default function Layout() {
  const location = useLocation();
  const isHomePage = location.pathname === '/';
  const [expandedMenus, setExpandedMenus] = useState<Set<string>>(new Set(['analysis']));
  const { user, showLoginModal, logout } = useAuth();

  const navItems: NavItem[] = [
    { to: '/', icon: Home, label: '메인' },
    {
      to: '/connect',
      icon: Plug,
      label: 'API 연결',
      children: [
        { to: '/connect', icon: Settings, label: 'API 연결 설정' },
        { to: '/connect/assemble', icon: Layers, label: '데이터 조립' },
      ]
    },
    {
      to: '/analysis',
      icon: BarChart3,
      label: '분석',
      children: [
        { to: '/analysis', icon: BarChart3, label: '시계열 분석' },
        { to: '/analysis/static', icon: Activity, label: '정적 데이터 분석' },
        { to: '/analysis/ontology', icon: Network, label: '온톨로지' },
        { to: '/analysis/graph', icon: Share2, label: '그래프 분석' },
        { to: '/analysis/archive', icon: Archive, label: '분석 아카이브' },
      ]
    },
    { to: '/reports', icon: FileText, label: '보고서' },
    { to: '/developer', icon: Code, label: '개발자도구' },
  ];

  const toggleMenu = (menuKey: string) => {
    const newExpanded = new Set(expandedMenus);
    if (newExpanded.has(menuKey)) {
      newExpanded.delete(menuKey);
    } else {
      newExpanded.add(menuKey);
    }
    setExpandedMenus(newExpanded);
  };

  const isMenuActive = (item: NavItem): boolean => {
    if (item.children) {
      return item.children.some(child => location.pathname === child.to);
    }
    return location.pathname === item.to;
  };

  const renderNavItem = (item: NavItem) => {
    const Icon = item.icon;
    const hasChildren = item.children && item.children.length > 0;
    const isExpanded = expandedMenus.has(item.to);
    const isActive = isMenuActive(item);

    if (hasChildren) {
      return (
        <li key={item.to}>
          <button
            className={`nav-link nav-parent ${isActive ? 'active' : ''}`}
            onClick={() => toggleMenu(item.to)}
          >
            <Icon size={20} strokeWidth={2} />
            <span>{item.label}</span>
            <span className="nav-chevron">
              {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            </span>
          </button>
          {isExpanded && (
            <ul className="nav-children">
              {item.children!.map(child => {
                const ChildIcon = child.icon;
                return (
                  <li key={child.to}>
                    <NavLink
                      to={child.to}
                      end={child.to === '/analysis' || child.to === '/connect'}
                      className={({ isActive }) =>
                        `nav-link nav-child ${isActive ? 'active' : ''}`
                      }
                    >
                      <ChildIcon size={16} strokeWidth={2} />
                      <span>{child.label}</span>
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          )}
        </li>
      );
    }

    return (
      <li key={item.to}>
        <NavLink
          to={item.to}
          className={({ isActive }) =>
            `nav-link ${isActive ? 'active' : ''}`
          }
        >
          <Icon size={20} strokeWidth={2} />
          <span>{item.label}</span>
        </NavLink>
      </li>
    );
  };

  return (
    <div className="app-container">
      <nav className="sidebar">
        <div className="logo-area">
          <img src={logoImage} alt="Hexa Analytics" className="logo-image" />
        </div>

        <div className="nav-section">
          <div className="nav-label">MENU</div>
          <ul className="nav-list">
            {navItems.map(item => renderNavItem(item))}
          </ul>
        </div>

        {/* 사이드바 하단 로그인/사용자 영역 */}
        <div className="sidebar-footer">
          {user ? (
            <div className="user-info">
              <div className="user-avatar">
                <User size={18} />
              </div>
              <div className="user-details">
                <span className="user-email">{user.email}</span>
              </div>
              <button className="logout-btn" onClick={logout} title="로그아웃">
                <LogOut size={18} />
              </button>
            </div>
          ) : (
            <button className="login-btn" onClick={showLoginModal}>
              <LogIn size={18} />
              <span>로그인</span>
            </button>
          )}
        </div>
      </nav>
      <main className={`main-content ${isHomePage ? 'no-padding' : ''}`}>
        <div className="content-wrapper">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
