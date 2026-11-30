"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { apiFetch } from "@/lib/apiClient";
import type { ProjectRow } from "@/lib/types";

interface WorkspaceState {
  loadingProjects: boolean;
  /** True while the selected project's own data is loading. Add your per-project data below and set this from it. */
  loadingProject: boolean;
  projectsError: string | null;
  projectDataError: string | null;
  /** Every project the signed-in person can see. */
  projects: ProjectRow[];
  /** The selected project's id (the picker in the header changes it). */
  pid: string | null;
  setPid: (id: string) => void;
  project: ProjectRow | null;
  refreshProjects: () => Promise<void>;
  /** Reloads the selected project's data. Extend it with whatever your features load per project. */
  refreshProjectData: () => Promise<void>;
  /** Moves every time something about the project's data may have changed (after a save, or a realtime change). */
  dataVersion: number;
  /** Puts an already-saved project row (a PATCH response) in place without a full reload. */
  updateProject: (updated: ProjectRow) => void;
}

const Ctx = createContext<WorkspaceState | null>(null);

export function useWorkspace() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useWorkspace must be used inside WorkspaceProvider");
  return ctx;
}

const PID_KEY = "app:project";

/**
 * The signed-in person's projects and which one is selected, shared by every page under the dashboard layout.
 *
 * To add your own per-project data (leads, tasks, documents...): load it in `refreshProjectData`, keep it in state
 * here, expose it on the context, and (optionally) subscribe to its table with Supabase realtime. The dashboard,
 * Organization and Billing pages in this starter do not need any of that.
 */
export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [pid, setPidState] = useState<string | null>(null);
  const [loadingProject, setLoadingProject] = useState(true);
  const [projectDataError, setProjectDataError] = useState<string | null>(null);
  const [dataVersion, setDataVersion] = useState(0);

  const refreshProjects = useCallback(async () => {
    setLoadingProjects(true);
    setProjectsError(null);
    try {
      const data = await apiFetch<ProjectRow[]>("/v1/projects");
      setProjects(data);
      setPidState((cur) => {
        if (cur && data.some((p) => p.id === cur)) return cur;
        let saved: string | null = null;
        try {
          saved = localStorage.getItem(PID_KEY);
        } catch {
          /* storage blocked: start from the first project */
        }
        return saved && data.some((p) => p.id === saved) ? saved : (data[0]?.id ?? null);
      });
    } catch (e) {
      console.error("Failed to load projects", e);
      setProjectsError(e instanceof Error ? e.message : "Couldn't load your projects.");
    } finally {
      setLoadingProjects(false);
    }
  }, []);

  const setPid = useCallback((id: string) => {
    setPidState(id);
    try {
      localStorage.setItem(PID_KEY, id);
    } catch {
      /* storage blocked: the choice just is not remembered */
    }
  }, []);

  const refreshProjectData = useCallback(async () => {
    if (!pid) return;
    setDataVersion((v) => v + 1);
    setLoadingProject(true);
    setProjectDataError(null);
    // Load your per-project data here (use Promise.allSettled so one failing request does not blank the rest).
    setLoadingProject(false);
  }, [pid]);

  useEffect(() => {
    void refreshProjects();
  }, [refreshProjects]);

  useEffect(() => {
    void refreshProjectData();
  }, [refreshProjectData]);

  const project = projects.find((p) => p.id === pid) ?? null;
  const updateProject = useCallback((updated: ProjectRow) => {
    setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
  }, []);

  const value = useMemo<WorkspaceState>(
    () => ({ loadingProjects, loadingProject, projectsError, projectDataError, projects, pid, setPid, project, refreshProjects, refreshProjectData, dataVersion, updateProject }),
    [loadingProjects, loadingProject, projectsError, projectDataError, projects, pid, setPid, project, refreshProjects, refreshProjectData, dataVersion, updateProject]
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
