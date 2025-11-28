import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { DataSource, AnalysisResult, Report, TimeSeriesData } from '../types';

interface AppState {
  dataSources: DataSource[];
  analyses: AnalysisResult[];
  reports: Report[];

  // Data Source Actions
  addDataSource: (source: Omit<DataSource, 'id' | 'status'>) => void;
  updateDataSource: (id: string, updates: Partial<DataSource>) => void;
  removeDataSource: (id: string) => void;
  setDataSourceData: (id: string, data: TimeSeriesData[]) => void;

  // Analysis Actions
  addAnalysis: (analysis: AnalysisResult) => void;
  removeAnalysis: (id: string) => void;

  // Report Actions
  addReport: (report: Report) => void;
  removeReport: (id: string) => void;
}

export const useStore = create<AppState>()(
  persist(
    (set) => ({
      dataSources: [],
      analyses: [],
      reports: [],

      addDataSource: (source) => set((state) => ({
        dataSources: [...state.dataSources, {
          ...source,
          id: crypto.randomUUID(),
          status: 'disconnected'
        }]
      })),

      updateDataSource: (id, updates) => set((state) => ({
        dataSources: state.dataSources.map(s =>
          s.id === id ? { ...s, ...updates } : s
        )
      })),

      removeDataSource: (id) => set((state) => ({
        dataSources: state.dataSources.filter(s => s.id !== id)
      })),

      setDataSourceData: (id, data) => set((state) => ({
        dataSources: state.dataSources.map(s =>
          s.id === id ? { ...s, data, status: 'connected', lastSync: new Date().toISOString() } : s
        )
      })),

      addAnalysis: (analysis) => set((state) => ({
        analyses: [...state.analyses, analysis]
      })),

      removeAnalysis: (id) => set((state) => ({
        analyses: state.analyses.filter(a => a.id !== id)
      })),

      addReport: (report) => set((state) => ({
        reports: [...state.reports, report]
      })),

      removeReport: (id) => set((state) => ({
        reports: state.reports.filter(r => r.id !== id)
      })),
    }),
    {
      name: 'timeseries-storage',
    }
  )
);
