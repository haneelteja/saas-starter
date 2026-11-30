"use client";
import { useEffect, useState } from "react";
import { Folder, Loader2, Mail, Plus, Trash2, UserCircle2 } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/apiClient";
import { useWorkspace } from "@/components/WorkspaceProvider";
import type { InviteRow, MemberRow, MembershipRole } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select } from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Paged } from "@/components/TablePagination";

const INVITABLE_ROLES: { value: MembershipRole; label: string; blurb: string }[] = [
  { value: "admin", label: "Admin", blurb: "Full access: manage connections, invite others, edit everything." },
  { value: "viewer", label: "Viewer", blurb: "Read-only access to everything." },
  { value: "project_viewer", label: "Project viewer", blurb: "Read-only, scoped to specific projects only." },
];

const ROLE_VARIANT: Record<MembershipRole, "default" | "secondary" | "success"> = {
  owner: "success",
  admin: "default",
  viewer: "secondary",
  project_viewer: "secondary",
};

function roleLabel(role: MembershipRole): string {
  if (role === "owner") return "Owner";
  return INVITABLE_ROLES.find((r) => r.value === role)?.label ?? role;
}

export function TeamSettings({ orgId, orgName }: { orgId: string; orgName?: string | null }) {
  const { projects } = useWorkspace();
  const orgProjects = projects.filter((p) => p.org_id === orgId);
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [invites, setInvites] = useState<InviteRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<MembershipRole>("admin");
  const [sendingInvite, setSendingInvite] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteEmailError, setInviteEmailError] = useState<string | null>(null);
  const [inviteSent, setInviteSent] = useState<string | null>(null);
  const [inviteProjectIds, setInviteProjectIds] = useState<string[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  // project_viewer is the only role scoped to specific projects (see
  // packages/db/supabase/migrations/0001_init.sql's project_client_access) —
  // every other role sees every project in the org automatically.
  const [managingAccess, setManagingAccess] = useState<MemberRow | null>(null);
  const [accessProjectIds, setAccessProjectIds] = useState<string[]>([]);
  const [accessLoading, setAccessLoading] = useState(false);
  const [accessSaving, setAccessSaving] = useState(false);
  const [accessError, setAccessError] = useState<string | null>(null);

  async function refresh() {
    setLoading(true);
    setError(null);
    try {
      const [m, i] = await Promise.all([
        apiFetch<MemberRow[]>(`/v1/orgs/${orgId}/members`),
        apiFetch<InviteRow[]>(`/v1/orgs/${orgId}/invites`),
      ]);
      setMembers(m);
      setInvites(i);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't load the team.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId]);

  async function sendInvite() {
    if (!inviteEmail.trim()) return;
    setSendingInvite(true);
    setInviteError(null);
    setInviteEmailError(null);
    try {
      await apiFetch(`/v1/orgs/${orgId}/invites`, {
        method: "POST",
        body: JSON.stringify({
          email: inviteEmail.trim(),
          role: inviteRole,
          projectIds: inviteRole === "project_viewer" ? inviteProjectIds : undefined,
        }),
      });
      setInviteSent(inviteEmail.trim());
      setInviteEmail("");
      setInviteProjectIds([]);
      await refresh();
    } catch (e) {
      const issues = e instanceof ApiError && Array.isArray((e.body as { issues?: unknown })?.issues)
        ? ((e.body as { issues: { path: string; message: string }[] }).issues)
        : null;
      const emailIssue = issues?.find((i) => i.path === "email");
      if (emailIssue) {
        setInviteEmailError(emailIssue.message);
      } else {
        setInviteError(
          e instanceof ApiError && e.status === 403
            ? "Only an owner or admin can invite teammates."
            : e instanceof ApiError
              ? e.message
              : "Couldn't send the invite."
        );
      }
    } finally {
      setSendingInvite(false);
    }
  }

  async function changeRole(membershipId: string, role: MembershipRole) {
    setBusyId(membershipId);
    setError(null);
    try {
      await apiFetch(`/v1/orgs/${orgId}/members/${membershipId}`, { method: "PATCH", body: JSON.stringify({ role }) });
      await refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't change that member's role.");
    } finally {
      setBusyId(null);
    }
  }

  async function removeMember(membershipId: string) {
    if (!confirm("Remove this person from the organization?")) return;
    setBusyId(membershipId);
    setError(null);
    try {
      await apiFetch(`/v1/orgs/${orgId}/members/${membershipId}`, { method: "DELETE" });
      await refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't remove that member.");
    } finally {
      setBusyId(null);
    }
  }

  async function revokeInvite(inviteId: string) {
    setBusyId(inviteId);
    try {
      await apiFetch(`/v1/orgs/${orgId}/invites/${inviteId}/revoke`, { method: "POST" });
      await refresh();
    } catch {
      setError("Couldn't revoke that invite.");
    } finally {
      setBusyId(null);
    }
  }

  async function openAccessDialog(member: MemberRow) {
    setManagingAccess(member);
    setAccessError(null);
    setAccessLoading(true);
    try {
      const { projectIds } = await apiFetch<{ projectIds: string[] }>(`/v1/orgs/${orgId}/members/${member.id}/projects`);
      setAccessProjectIds(projectIds);
    } catch (e) {
      setAccessError(e instanceof ApiError ? e.message : "Couldn't load this member's project access.");
    } finally {
      setAccessLoading(false);
    }
  }

  function toggleAccessProject(projectId: string) {
    setAccessProjectIds((ids) => (ids.includes(projectId) ? ids.filter((id) => id !== projectId) : [...ids, projectId]));
  }

  function toggleInviteProject(projectId: string) {
    setInviteProjectIds((ids) => (ids.includes(projectId) ? ids.filter((id) => id !== projectId) : [...ids, projectId]));
  }

  async function saveAccess() {
    if (!managingAccess) return;
    setAccessSaving(true);
    setAccessError(null);
    try {
      await apiFetch(`/v1/orgs/${orgId}/members/${managingAccess.id}/projects`, {
        method: "PUT",
        body: JSON.stringify({ projectIds: accessProjectIds }),
      });
      setManagingAccess(null);
    } catch (e) {
      setAccessError(e instanceof ApiError ? e.message : "Couldn't save project access.");
    } finally {
      setAccessSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0 border-b border-border bg-subtle rounded-t-xl py-4">
        <div>
          <CardTitle>Team</CardTitle>
          <CardDescription>The project creator stays owner. Invite others as admin or a more limited role.</CardDescription>
        </div>
        <Button
          size="sm"
          onClick={() => {
            setInviting(true);
            setInviteError(null);
            setInviteEmailError(null);
            setInviteSent(null);
            setInviteProjectIds([]);
          }}
        >
          <Plus className="h-3.5 w-3.5" />
          Invite
        </Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 pt-5">
        {error && <p className="text-sm text-destructive-ink">{error}</p>}
        {loading ? (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading team…
          </div>
        ) : (
          <>
            <Paged items={members} label="members">{(pageRows) => (
<Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Member</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageRows.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell className="font-medium text-foreground">
                      <span className="inline-flex items-center gap-1.5">
                        <UserCircle2 className="h-4 w-4 text-muted-foreground" />
                        {m.email ?? m.user_id}
                      </span>
                    </TableCell>
                    <TableCell>
                      {m.role === "owner" ? (
                        <Badge variant={ROLE_VARIANT.owner}>Owner</Badge>
                      ) : (
                        <Select
                          value={m.role}
                          disabled={busyId === m.id}
                          onChange={(e) => changeRole(m.id, e.target.value as MembershipRole)}
                          className="h-8 w-[160px] text-xs"
                        >
                          {INVITABLE_ROLES.map((r) => (
                            <option key={r.value} value={r.value}>
                              {r.label}
                            </option>
                          ))}
                        </Select>
                      )}
                    </TableCell>
                    <TableCell>
                      <span className="inline-flex items-center gap-1">
                        {m.role === "project_viewer" && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            disabled={busyId === m.id}
                            onClick={() => openAccessDialog(m)}
                            title="Choose which projects this member can see"
                          >
                            <Folder className="h-3.5 w-3.5" />
                          </Button>
                        )}
                        {m.role !== "owner" && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-destructive-ink hover:bg-destructive/10 hover:text-destructive-ink"
                            disabled={busyId === m.id}
                            onClick={() => removeMember(m.id)}
                            title="Remove from organization"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>)}
</Paged>

            {invites.length > 0 && (
              <div className="flex flex-col gap-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pending invites</p>
                {invites.map((inv) => (
                  <div key={inv.id} className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-border px-3 py-2">
                    <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                      <Mail className="h-3.5 w-3.5" />
                      {inv.email}
                      <Badge variant="secondary" className="font-normal">
                        {roleLabel(inv.role)}
                      </Badge>
                    </span>
                    <Button variant="outline" size="sm" disabled={busyId === inv.id} onClick={() => revokeInvite(inv.id)}>
                      Revoke
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </CardContent>

      <Dialog
        open={inviting}
        onOpenChange={(v) => {
          setInviting(v);
          if (!v) setInviteSent(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Invite a teammate</DialogTitle>
            <DialogDescription>
              {orgName ? (
                <>
                  Invite to <span className="font-medium text-foreground">{orgName}</span>. They&apos;ll get an email with a link to
                  accept. The invite expires in 7 days.
                </>
              ) : (
                "They'll get an email with a link to accept. The invite expires in 7 days."
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="invite-email" required>
                Email
              </Label>
              <Input
                id="invite-email"
                type="email"
                placeholder="teammate@company.com"
                value={inviteEmail}
                onChange={(e) => {
                  setInviteEmail(e.target.value);
                  if (inviteEmailError) setInviteEmailError(null);
                }}
                aria-invalid={inviteEmailError ? true : undefined}
                autoFocus
              />
              {inviteEmailError && <p className="text-sm text-destructive-ink">{inviteEmailError}</p>}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="invite-role">Role</Label>
              <Select id="invite-role" value={inviteRole} onChange={(e) => setInviteRole(e.target.value as MembershipRole)}>
                {INVITABLE_ROLES.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </Select>
              <p className="text-xs text-muted-foreground">{INVITABLE_ROLES.find((r) => r.value === inviteRole)?.blurb}</p>
            </div>
            {inviteRole === "project_viewer" && (
              <div className="flex flex-col gap-1.5">
                <Label>Projects</Label>
                {orgProjects.length === 0 ? (
                  <p className="text-xs text-muted-foreground">This organization has no projects yet.</p>
                ) : (
                  <div className="flex flex-col gap-2 rounded-md border border-border p-3">
                    {orgProjects.map((p) => (
                      <label key={p.id} className="flex items-center gap-2 text-sm">
                        <input type="checkbox" checked={inviteProjectIds.includes(p.id)} onChange={() => toggleInviteProject(p.id)} />
                        {p.name}
                      </label>
                    ))}
                  </div>
                )}
                <p className="text-xs text-muted-foreground">
                  {inviteProjectIds.length === 0
                    ? "No projects checked. They'll have nothing to see until you assign some from the Team list."
                    : "You can change this anytime from the Team list after they join."}
                </p>
              </div>
            )}
            {inviteError && <p className="text-sm text-destructive-ink">{inviteError}</p>}
            {inviteSent && (
              <p className="text-sm font-medium text-success-ink">Invite sent to {inviteSent}.</p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setInviting(false)}>
              Done
            </Button>
            <Button onClick={sendInvite} disabled={sendingInvite || !inviteEmail.trim()}>
              {sendingInvite && <Loader2 className="h-4 w-4 animate-spin" />}
              {sendingInvite ? "Sending…" : "Send invite"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!managingAccess} onOpenChange={(v) => !v && !accessSaving && setManagingAccess(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Project access</DialogTitle>
            <DialogDescription>
              {managingAccess?.email ?? "This member"} will only see the projects checked below. Everything else in{" "}
              {orgName ?? "this organization"} stays hidden to them.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            {accessLoading ? (
              <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading…
              </div>
            ) : orgProjects.length === 0 ? (
              <p className="text-sm text-muted-foreground">This organization has no projects yet.</p>
            ) : (
              <div className="flex flex-col gap-2">
                {orgProjects.map((p) => (
                  <label key={p.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={accessProjectIds.includes(p.id)} onChange={() => toggleAccessProject(p.id)} />
                    {p.name}
                  </label>
                ))}
              </div>
            )}
            {accessError && <p className="text-sm text-destructive-ink">{accessError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setManagingAccess(null)} disabled={accessSaving}>
              Cancel
            </Button>
            <Button onClick={saveAccess} disabled={accessSaving || accessLoading}>
              {accessSaving && <Loader2 className="h-4 w-4 animate-spin" />}
              {accessSaving ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
