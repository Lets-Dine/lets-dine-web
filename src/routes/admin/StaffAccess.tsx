import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { ROLES_ENABLED, listCustomRoles, listStaff, updateStaffDetails } from '../../api/staff';
import { ROLE_LABEL, roleGrants } from '../../domain/permissions';
import type { Permission } from '../../domain/permissions';
import type { CustomRole, StaffMember } from '../../domain/types';
import { useAuth, useStaff } from '../../state/AuthContext';
import { useAsync } from '../../state/useAsync';
import { useUnsavedGuard } from '../../components/admin/UnsavedGuard';
import { ADMIN_QUIET, Field, Loading, Select, useCommand } from '../../components/admin/kit';
import { Avatar } from '../../components/admin/Avatar';
import { PermissionChecklist } from '../../components/admin/PermissionChecklist';
import { SaveBar } from '../../components/admin/SaveBar';
import { ChevronLeft } from '../../components/icons';
import { DISPLAY, cx } from '../../components/ui';

/**
 * What one person may do: a role to start from, then anything ticked or unticked for them alone. A page of its own
 * (rather than a section of their profile) because it is a task with its own length, save and way back.
 */
export function StaffAccess() {
  const { memberId = '' } = useParams();
  const staff = useStaff();
  const roster = useAsync(() => listStaff(staff), [staff]);
  const roles = useAsync(() => listCustomRoles(), [staff]);

  if (!ROLES_ENABLED) return <Navigate to={`/admin/staff/${memberId}`} replace />;
  if (memberId === staff.id) return <Navigate to="/admin/profile" replace />;
  const failed = roster.error ?? roles.error;
  if (!roster.data || !roles.data) {
    return failed ? <p className="rounded-2xl bg-berry/10 px-4 py-3 text-[14px] text-berry ring-1 ring-berry/25 ring-inset">{failed.message}</p> : <Loading />;
  }
  const member = roster.data.find((m) => m.id === memberId);
  if (!member)
    return (
      <p className="py-16 text-center text-[14px] text-ink-3">
        That person is no longer on the team.{' '}
        <Link to="/admin/staff" className="font-semibold text-flame-1">
          Back to staff
        </Link>
      </p>
    );

  return <AccessEditor key={member.id} member={member} customRoles={roles.data} onSaved={roster.reload} />;
}

function AccessEditor({ member, customRoles, onSaved }: { member: StaffMember; customRoles: CustomRole[]; onSaved: () => void }) {
  const { allows } = useAuth();
  const canEdit = allows('settings:edit');
  const { busy, run } = useCommand();

  const [customRoleId, setCustomRoleId] = useState<string | null>(member.customRoleId ?? null);
  const [granted, setGranted] = useState<Permission[]>(member.grantedPermissions ?? []);
  const [revoked, setRevoked] = useState<Permission[]>(member.revokedPermissions ?? []);
  const [justSaved, setJustSaved] = useState(false);
  const saveRef = useRef<() => void>(() => {});

  const customRole = customRoleId ? customRoles.find((r) => r.id === customRoleId) : undefined;
  const base = new Set<Permission>(customRole?.permissions ?? roleGrants(member.role));
  const effective = new Set<Permission>([...base, ...granted].filter((p) => !revoked.includes(p)));
  const changed = granted.length + revoked.length;

  const sameSet = (a: Permission[], b: Permission[]) => a.length === b.length && a.every((p) => b.includes(p));
  const dirty =
    customRoleId !== (member.customRoleId ?? null) || !sameSet(granted, member.grantedPermissions ?? []) || !sameSet(revoked, member.revokedPermissions ?? []);
  const guard = useUnsavedGuard(dirty);
  const canSave = canEdit && dirty && !busy;

  /** Ticking what the role does not give is a grant; unticking what it does give is a revoke; putting either back clears it. */
  const toggle = (permission: Permission, on: boolean) => {
    const inBase = base.has(permission);
    setGranted((g) => (on && !inBase ? [...g, permission] : g.filter((p) => p !== permission)));
    setRevoked((r) => (!on && inBase ? [...r, permission] : r.filter((p) => p !== permission)));
  };

  const reset = () => {
    setCustomRoleId(member.customRoleId ?? null);
    setGranted(member.grantedPermissions ?? []);
    setRevoked(member.revokedPermissions ?? []);
  };

  const save = () => {
    if (!canSave) return;
    void run('save', () => updateStaffDetails(member.id, { customRoleId, grantedPermissions: granted, revokedPermissions: revoked })).then((ok) => {
      if (!ok) return;
      onSaved();
      setJustSaved(true);
      window.setTimeout(() => setJustSaved(false), 1800);
    });
  };
  useEffect(() => {
    saveRef.current = save;
  });

  // ⌘S / Ctrl+S saves, as on every editor page.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="w-full max-w-4xl pb-28">
      <Link to={`/admin/staff/${member.id}`} className="mb-6 inline-flex items-center gap-1 text-[13px] font-semibold text-ink-3 transition-colors hover:text-ink">
        <ChevronLeft size={15} /> {member.name}
      </Link>

      <header className="mb-8 flex animate-rise items-center gap-4 sm:gap-5">
        <Avatar name={member.name} src={member.avatarUrl} className="size-14 text-2xl sm:size-16" />
        <div className="min-w-0">
          <h1 className={cx(DISPLAY, 'text-[clamp(26px,4vw,36px)] tracking-[-0.02em]')}>Access for {member.name}</h1>
          <p className="mt-1 text-[13.5px] text-ink-3">
            {ROLE_LABEL[member.role]} · {member.email}
          </p>
        </div>
      </header>

      {member.role === 'OWNER' ? (
        <p className="max-w-[56ch] text-[14.5px] leading-relaxed text-ink-3">
          Owners always hold every permission, so there is nothing to change. Make them a manager first if you want to limit what they can do.
        </p>
      ) : (
        <>
          <div className="grid gap-5 sm:grid-cols-[minmax(0,20rem)_1fr] sm:items-end">
            <Field label="Role" hint={customRole ? 'Set under Staff → Roles.' : `The ${ROLE_LABEL[member.role]} defaults.`}>
              <Select
                value={customRoleId ?? ''}
                disabled={!canEdit}
                onChange={(next) => setCustomRoleId(next || null)}
                options={[{ value: '', label: `${ROLE_LABEL[member.role]} defaults` }, ...customRoles.map((r) => ({ value: r.id, label: r.name }))]}
              />
            </Field>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 sm:justify-end sm:pb-1">
              <p aria-live="polite" className="text-[13.5px] text-ink-3 tnum">
                {effective.size} {effective.size === 1 ? 'permission' : 'permissions'} allowed
                {changed > 0 && ` · ${changed} changed from the role`}
              </p>
              {canEdit && changed > 0 && (
                <button
                  type="button"
                  className={cx(ADMIN_QUIET, 'h-8 px-3 text-[13px]')}
                  onClick={() => {
                    setGranted([]);
                    setRevoked([]);
                  }}
                >
                  Reset to role defaults
                </button>
              )}
            </div>
          </div>

          <div className="mt-6">
            <PermissionChecklist value={effective} base={base} disabled={!canEdit} onToggle={toggle} locked={(p, on) => !on && !allows(p)} />
          </div>
          <p className="mt-4 max-w-[60ch] text-[12.5px] leading-relaxed text-ink-4">
            Changes apply as soon as you save. You can only give permissions you hold yourself.
          </p>
        </>
      )}

      {guard.dialog}
      {canEdit && member.role !== 'OWNER' && <SaveBar dirty={dirty} justSaved={justSaved} busy={busy} canSave={canSave} onSave={save} onDiscard={reset} />}
    </div>
  );
}
