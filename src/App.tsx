import { useState, useEffect, createContext, useContext } from "react";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import Layout from "./components/Layout";
import HomePage from "./pages/HomePage";
import ConnectPage from "./pages/ConnectPage";
import DataAssemblePage from "./pages/DataAssemblePage";
import AnalysisPage from "./pages/AnalysisPage";
import AnalysisArchivePage from "./pages/AnalysisArchivePage";
import StaticAnalysisPage from "./pages/StaticAnalysisPage";
import OntologyPage from "./pages/OntologyPage";
import GraphPage from "./pages/GraphPage";
import ReportsPage from "./pages/ReportsPage";
import DeveloperPage from "./pages/DeveloperPage";
import LoginModal from "./components/LoginModal";
import { supabase } from "./services/supabase";
import type { User } from "@supabase/supabase-js";
import "./App.css";

// Auth Context
interface AuthContextType {
  user: User | null;
  showLoginModal: () => void;
  hideLoginModal: () => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within AuthProvider");
  return context;
}

function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loginModalOpen, setLoginModalOpen] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
      if (session?.user) setLoginModalOpen(false);
    });

    return () => subscription.unsubscribe();
  }, []);

  const logout = async () => {
    await supabase.auth.signOut();
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{
      user,
      showLoginModal: () => setLoginModalOpen(true),
      hideLoginModal: () => setLoginModalOpen(false),
      logout
    }}>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Layout />}>
            <Route index element={<HomePage />} />
            <Route path="connect" element={<ConnectPage />} />
            <Route path="connect/assemble" element={<DataAssemblePage />} />
            <Route path="analysis" element={<AnalysisPage />} />
            <Route path="analysis/static" element={<StaticAnalysisPage />} />
            <Route path="analysis/archive" element={<AnalysisArchivePage />} />
            <Route path="analysis/ontology" element={<OntologyPage />} />
            <Route path="analysis/graph" element={<GraphPage />} />
            <Route path="reports" element={<ReportsPage />} />
            <Route path="developer" element={<DeveloperPage />} />
          </Route>
        </Routes>
        {loginModalOpen && <LoginModal onClose={() => setLoginModalOpen(false)} />}
      </BrowserRouter>
    </AuthContext.Provider>
  );
}

export default App;
