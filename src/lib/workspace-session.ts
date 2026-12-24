const STORAGE_KEY = 'resourceiq.workspace.session';

/** Session token issued by the workspace email/password sign-in. */
export function getWorkspaceToken(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setWorkspaceToken(token: string): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, token);
  } catch {
    // Storage unavailable (private mode); session lasts for this tab only.
  }
}

export function clearWorkspaceToken(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage failures on sign-out.
  }
}
