import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { DataSource, AnalysisResult, Report, TimeSeriesData, AnalysisTemplate, TemplateExecutionResult } from '../types';

interface AppState {
  dataSources: DataSource[];
  analyses: AnalysisResult[];
  reports: Report[];
  analysisTemplates: AnalysisTemplate[];
  templateExecutions: TemplateExecutionResult[];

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

  // Analysis Template Actions
  addAnalysisTemplate: (template: Omit<AnalysisTemplate, 'id' | 'createdAt' | 'updatedAt' | 'usageCount'>) => void;
  updateAnalysisTemplate: (id: string, updates: Partial<AnalysisTemplate>) => void;
  removeAnalysisTemplate: (id: string) => void;
  incrementTemplateUsage: (id: string) => void;
  addTemplateExecution: (execution: TemplateExecutionResult) => void;
}

export const useStore = create<AppState>()(
  persist(
    (set) => ({
      dataSources: [],
      analyses: [],
      reports: [],
      analysisTemplates: [],
      templateExecutions: [],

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

      // Analysis Template Actions
      addAnalysisTemplate: (template) => set((state) => ({
        analysisTemplates: [...state.analysisTemplates, {
          ...template,
          id: crypto.randomUUID(),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          usageCount: 0
        }]
      })),

      updateAnalysisTemplate: (id, updates) => set((state) => ({
        analysisTemplates: state.analysisTemplates.map(t =>
          t.id === id ? { ...t, ...updates, updatedAt: new Date().toISOString() } : t
        )
      })),

      removeAnalysisTemplate: (id) => set((state) => ({
        analysisTemplates: state.analysisTemplates.filter(t => t.id !== id)
      })),

      incrementTemplateUsage: (id) => set((state) => ({
        analysisTemplates: state.analysisTemplates.map(t =>
          t.id === id ? { ...t, usageCount: t.usageCount + 1, lastUsed: new Date().toISOString() } : t
        )
      })),

      addTemplateExecution: (execution) => set((state) => ({
        templateExecutions: [...state.templateExecutions, execution]
      })),
    }),
    {
      name: 'timeseries-storage',
    }
  )
);
