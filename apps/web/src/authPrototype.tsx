import { useEffect, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";

const API = import.meta.env.VITE_API_URL ?? "http://127.0.0.1:8000";

type Organization = { id: string; name: string; role: string };
type Member = { id: string; email: string; role: string };
type Project = {
  id: string;
  org_id: string;
  name: string;
  description: string | null;
  study_area_name: string | null;
  study_area_geojson: Record<string, unknown> | null;
};

async function request<T>(path: string, token: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...init?.headers,
    },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.detail ?? `Request failed (${response.status})`);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

function App() {
  const [token, setToken] = useState(() => sessionStorage.getItem("tnip-token") ?? "");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [organizationId, setOrganizationId] = useState("");
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProject, setSelectedProject] = useState<Project | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [memberRoles, setMemberRoles] = useState<Record<string, string>>({});
  const [organizationName, setOrganizationName] = useState("");
  const [workspaceView, setWorkspaceView] = useState<"projects" | "members">("projects");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("analyst");
  const [inviteUrl, setInviteUrl] = useState("");
  const [notice, setNotice] = useState("");
  const [projectName, setProjectName] = useState("");
  const [studyArea, setStudyArea] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [inviteToken, setInviteToken] = useState(() => new URLSearchParams(window.location.search).get("invite") ?? "");
  const [acceptEmail, setAcceptEmail] = useState(() => new URLSearchParams(window.location.search).get("email") ?? "");
  const [acceptPassword, setAcceptPassword] = useState("");

  async function loadOrganizations(activeToken: string) {
    const rows = await request<Organization[]>("/organizations", activeToken);
    setOrganizations(rows);
    setOrganizationId((current) => current && rows.some((row) => row.id === current) ? current : rows[0]?.id ?? "");
  }

  async function loadProjects(activeToken: string, orgId: string) {
    if (!orgId) { setProjects([]); return; }
    const rows = await request<Project[]>(`/organizations/${orgId}/projects`, activeToken);
    setProjects(rows);
  }

  async function loadMembers(activeToken: string, orgId: string) {
    if (!orgId) { setMembers([]); return; }
    const rows = await request<Member[]>(`/organizations/${orgId}/members`, activeToken);
    setMembers(rows);
    setMemberRoles({});
  }

  useEffect(() => {
    if (!token) return;
    loadOrganizations(token).catch((reason: Error) => {
      setError(reason.message);
      setToken("");
      sessionStorage.removeItem("tnip-token");
    });
  }, [token]);

  useEffect(() => {
    if (!token || !organizationId) return;
    loadProjects(token, organizationId).catch((reason: Error) => setError(reason.message));
    loadMembers(token, organizationId).catch((reason: Error) => setError(reason.message));
  }, [token, organizationId]);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      const response = await fetch(`${API}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.detail ?? "Sign in failed");
      sessionStorage.setItem("tnip-token", body.access_token);
      setToken(body.access_token);
      setPassword("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not connect to the API");
    } finally { setBusy(false); }
  }

  async function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!organizationId) return;
    setBusy(true); setError("");
    try {
      const project = await request<Project>(`/organizations/${organizationId}/projects`, token, {
        method: "POST",
        body: JSON.stringify({
          name: projectName,
          description: description || null,
          study_area_name: studyArea || null,
          study_area_geojson: null,
        }),
      });
      setProjects((rows) => [...rows, project]);
      setSelectedProject(project);
      setProjectName(""); setStudyArea(""); setDescription("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Project could not be created");
    } finally { setBusy(false); }
  }

  async function inviteMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!organizationId) return;
    setBusy(true); setError(""); setInviteUrl(""); setNotice("");
    try {
      const result = await request<{ status: string; email: string; role: string; token?: string }>(`/organizations/${organizationId}/members`, token, {
        method: "POST", body: JSON.stringify({ email: inviteEmail, role: inviteRole }),
      });
      if (result.token) {
        const url = new URL(window.location.href);
        url.search = new URLSearchParams({ invite: result.token, email: result.email }).toString();
        setInviteUrl(url.toString());
        setNotice("Invite created. Copy this one-time link and share it with the invited person.");
      } else {
        setNotice(`${result.email} was added to this organization as ${result.role}.`);
        await loadMembers(token, organizationId);
      }
      setInviteEmail("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Invitation could not be created");
    } finally { setBusy(false); }
  }

  async function updateMemberRole(member: Member) {
    const role = memberRoles[member.id] ?? member.role;
    setBusy(true); setError(""); setNotice("");
    try {
      await request(`/organizations/${organizationId}/members/${member.id}`, token, {
        method: "PATCH", body: JSON.stringify({ role }),
      });
      await loadMembers(token, organizationId);
      setNotice(`Updated ${member.email}'s role.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Role could not be updated");
    } finally { setBusy(false); }
  }

  async function removeMember(member: Member) {
    if (!window.confirm(`Remove ${member.email} from this organization?`)) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await request(`/organizations/${organizationId}/members/${member.id}`, token, { method: "DELETE" });
      await loadMembers(token, organizationId);
      setNotice(`Removed ${member.email} from this organization.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Member could not be removed");
    } finally { setBusy(false); }
  }

  async function createOrganization(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      await request("/organizations", token, { method: "POST", body: JSON.stringify({ name: organizationName }) });
      await loadOrganizations(token);
      setOrganizationName("");
      setNotice("Organization created.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Organization could not be created");
    } finally { setBusy(false); }
  }

  async function acceptInvitation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(`${API}/auth/accept-invite`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: inviteToken, email: acceptEmail, password: acceptPassword }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.detail ?? "Invitation could not be accepted");
      setInviteToken("");
      setInviteTokenState();
      setEmail(acceptEmail); setAcceptPassword("");
      setNotice("Your account is ready. Sign in to continue.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Invitation could not be accepted");
    } finally { setBusy(false); }
  }

  function setInviteTokenState() {
    const url = new URL(window.location.href);
    url.search = "";
    window.history.replaceState({}, "", url.toString());
  }

  function signOut() {
    sessionStorage.removeItem("tnip-token");
    setToken(""); setOrganizations([]); setProjects([]); setSelectedProject(null); setError("");
  }

  return (
    <main>
      <header>
        <strong>TRANSPORTATION NETWORK INTELLIGENCE</strong>
        <span>{token ? <button className="quiet" onClick={signOut}>Sign out</button> : "Foundation · Phase 1"}</span>
      </header>
      {!token ? (inviteToken ? (
        <section className="auth-card">
          <p className="eyebrow">ORGANIZATION INVITATION</p>
          <h1>Join your workspace</h1>
          <p>Set a password to accept the invitation for {acceptEmail || "your account"}.</p>
          <form onSubmit={acceptInvitation}>
            <label>Email<input type="email" value={acceptEmail} onChange={(e) => setAcceptEmail(e.target.value)} required /></label>
            <label>Create password<input type="password" autoComplete="new-password" minLength={12} value={acceptPassword} onChange={(e) => setAcceptPassword(e.target.value)} required /></label>
            {error && <div className="error" role="alert">{error}</div>}
            {notice && <div className="notice" role="status">{notice}</div>}
            <button disabled={busy}>{busy ? "Accepting…" : "Accept invitation"}</button>
          </form>
        </section>
      ) : (
        <section className="auth-card">
          <p className="eyebrow">LOCATION-AGNOSTIC TRANSPORT INTELLIGENCE</p>
          <h1>Sign in to your workspace</h1>
          <p>Choose a project and study area after signing in.</p>
          {notice && <div className="notice" role="status">{notice}</div>}
          <form onSubmit={signIn}>
            <label>Email<input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
            <label>Password<input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
            {error && <div className="error" role="alert">{error}</div>}
            <button disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
          </form>
          <small>For a new local workspace, create its first organization administrator with the API bootstrap command.</small>
        </section>
      )) : (
        <section className="workspace">
          <div className="workspace-head">
            <div><p className="eyebrow">PROJECT WORKSPACE</p><h1>Projects and study areas</h1></div>
            <div className="org-controls">
              <label className="org-picker">Organization
                <select value={organizationId} onChange={(e) => { setOrganizationId(e.target.value); setSelectedProject(null); }}>
                  {organizations.map((org) => <option value={org.id} key={org.id}>{org.name}</option>)}
                </select>
              </label>
              {organizations.find((org) => org.id === organizationId)?.role === "platform_admin" && <form className="org-create" onSubmit={createOrganization}>
                <input aria-label="New organization name" placeholder="New organization" value={organizationName} onChange={(e) => setOrganizationName(e.target.value)} maxLength={200} required />
                <button disabled={busy}>Add</button>
              </form>}
            </div>
          </div>
          <nav className="workspace-tabs" aria-label="Workspace sections">
            <button className={workspaceView === "projects" ? "active" : ""} onClick={() => setWorkspaceView("projects")}>Projects</button>
            <button className={workspaceView === "members" ? "active" : ""} onClick={() => setWorkspaceView("members")}>Members</button>
          </nav>
          {error && <div className="error" role="alert">{error}</div>}
          {notice && <div className="notice" role="status">{notice}</div>}
          {inviteUrl && <div className="invite-link"><label>One-time invitation link<input readOnly value={inviteUrl} onFocus={(e) => e.currentTarget.select()} /></label><small>Share it with the invited person. It expires in 3 days.</small></div>}
          {!organizations.length ? <div className="state">Your account is not assigned to an organization.</div> : (
            workspaceView === "members" ? (
              <div className="workspace-grid">
                <div className="project-list">
                  <h2>Organization members</h2>
                  {members.map((member) => <div className="member-row" key={member.id}>
                    <div><b>{member.email}</b><span>{member.role.replaceAll("_", " ")}</span></div>
                    {(organizations.find((org) => org.id === organizationId)?.role === "org_admin" || organizations.find((org) => org.id === organizationId)?.role === "platform_admin") && <div className="member-actions">
                      <select aria-label={`Role for ${member.email}`} value={memberRoles[member.id] ?? member.role} onChange={(e) => setMemberRoles((roles) => ({ ...roles, [member.id]: e.target.value }))}><option value="org_admin">Organization admin</option><option value="project_manager">Project manager</option><option value="analyst">Analyst</option><option value="viewer">Viewer</option></select>
                      <button className="quiet" disabled={busy || (memberRoles[member.id] ?? member.role) === member.role} onClick={() => updateMemberRole(member)}>Save</button>
                      <button className="danger" disabled={busy} onClick={() => removeMember(member)}>Remove</button>
                    </div>}
                  </div>)}
                  {!members.length && <div className="empty">No members are listed.</div>}
                </div>
                <div className="project-panel">
                  <p className="eyebrow">ACCESS MANAGEMENT</p><h2>Invite a member</h2>
                  {organizations.find((org) => org.id === organizationId)?.role === "org_admin" || organizations.find((org) => org.id === organizationId)?.role === "platform_admin" ? <form onSubmit={inviteMember}>
                    <label>Email<input type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} required /></label>
                    <label>Role<select value={inviteRole} onChange={(e) => setInviteRole(e.target.value)}><option value="project_manager">Project manager</option><option value="analyst">Analyst</option><option value="viewer">Viewer</option><option value="org_admin">Organization admin</option></select></label>
                    <small>New users receive a one-time link shown here. Existing users are added directly. Invitations are not emailed.</small>
                    <button disabled={busy}>{busy ? "Creating…" : "Invite member"}</button>
                  </form> : <div className="empty">Only organization administrators can invite members.</div>}
                </div>
              </div>
            ) : (
            <div className="workspace-grid">
              <div className="project-list">
                <h2>Your projects</h2>
                {projects.length ? projects.map((project) => (
                  <button className={`project-row ${selectedProject?.id === project.id ? "selected" : ""}`} key={project.id} onClick={() => setSelectedProject(project)}>
                    <b>{project.name}</b><span>{project.study_area_name || "Study area not set"}</span>
                  </button>
                )) : <div className="empty">No projects yet. Create one to set up a study area.</div>}
              </div>
              <div className="project-panel">
                {selectedProject ? <>
                  <p className="eyebrow">SELECTED PROJECT</p><h2>{selectedProject.name}</h2>
                  <p>{selectedProject.description || "No project description yet."}</p>
                  <div className="state"><b>Study area</b><br />{selectedProject.study_area_name || "Not set"}<br /><small>Choose any supported location. Add its boundary and data in the network setup phase.</small></div>
                </> : <>
                  <p className="eyebrow">NEW PROJECT</p><h2>Create a project</h2>
                  <form onSubmit={createProject}>
                    <label>Project name<input value={projectName} onChange={(e) => setProjectName(e.target.value)} maxLength={200} required /></label>
                    <label>Study area name<input value={studyArea} onChange={(e) => setStudyArea(e.target.value)} maxLength={200} placeholder="Any city, region, or custom area" /></label>
                    <label>Description<textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} /></label>
                    <button disabled={busy || !organizationId}>{busy ? "Creating…" : "Create project"}</button>
                  </form>
                </>}
              </div>
            </div>
            )
          )}
        </section>
      )}
      <footer>Traffic metrics appear only when supported by the selected project's data.</footer>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
