import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, NavLink, useNavigate, useParams } from 'react-router-dom';
import { ROLES_ENABLED, createCustomRole, deleteCustomRole, updateCustomRole } from '../../api/staff';
import { PERMISSION_GROUPS, ROLE_LABEL, roleGrants } from '../../domain/permissions';
import type { Permission } from '../../domain/permissions';
import type { CustomRole, StaffMember, StaffRole } from '../../domain/types';
import { useAuth } from '../../state/AuthContext';
import { useUnsavedGuard } from '../../components/admin/UnsavedGuard';
import { ADMIN_DANGER, ADMIN_GHOST, Field, Loading, Select, useCommand } from '../../components/admin/kit';
import { PermissionChecklist } from '../../components/admin/PermissionChecklist';
import { SaveBar } from '../../components/admin/SaveBar';
import { ChevronLeft, Plus } from '../../components/icons';
import { DISPLAY, cx } from '../../components/ui';
import { useCustomRoles, useStaffRoster } from '../../state/queries';

const STARTS: { value: '' | StaffRole; label: string }[] = [
  { value: '', label: 'Nothing ticked' },
  { value: 'STAFF', label: `${ROLE_LABEL.STAFF} defaults` },
  { value: 'MANAGER', label: `${ROLE_LABEL.MANAGER} defaults` },
];

/** What the checklist shows, so the server knows. A role's defaults also carry UI-only aliases (`finance:view`) the server rejects. */
const ON_CHECKLIST = new Set<Permission>(PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => i.permission)));

const peopleLabel =(n: number) => (n === 0 ? 'Nobody yet' : n === 1 ? '1 person' : `${n} people`);

/**
 * The restaurant's own roles: a list down the left, the selected one's name and permissions on the right. The selection
 * lives in the address (`/admin/staff/roles/:roleId`, or `new`), so a role can be linked to and the back button works.
 * On a phone the two are separate screens: the list, then the editor.
 */
export function Roles() {
  const { roleId } = useParams();
  const { allows } = useAuth();
  const canEdit = allows('settings:edit');
  const roles = useCustomRoles();
  const roster = useStaffRoster();

  if (!ROLES_ENABLED) return <Navigate to="/admin/staff" replace />;
  if (!roles.data) {
    return roles.error ? <p className="rounded-2xl bg-berry/10 px-4 py-3 text-[14px] text-berry ring-1 ring-berry/25 ring-inset">{roles.error.message}</p> : <Loading />;
  }

  const list = roles.data;
  const selected = roleId && roleId !== 'new' ? list.find((r) => r.id === roleId) : undefined;
  const missing = Boolean(roleId && roleId !== 'new' && !selected && !roles.loading);
  const holders = (id: string) => (roster.data ?? []).filter((m) => m.customRoleId === id);
  const reloadAll = () => {
    roles.reload();
    roster.reload();
  };

  return (
    <div className="w-full pb-28">
      <Link to="/admin/staff" className="mb-6 inline-flex items-center gap-1 text-[13px] font-semibold text-ink-3 transition-colors hover:text-ink">
        <ChevronLeft size={15} /> Staff
      </Link>

      <header className="mb-8 animate-rise">
        <h1 className={cx(DISPLAY, 'text-[clamp(30px,5vw,46px)] tracking-[-0.02em]')}>Roles</h1>
        <p className="mt-2 max-w-[60ch] text-[14.5px] leading-relaxed text-ink-3">
          Give a cashier or a head chef exactly the access the job needs, without making them a manager. A role is a list of permissions; anyone holding it follows it.
        </p>
      </header>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-14 gap-y-8 lg:grid-cols-[16rem_minmax(0,1fr)]">
        {/* On a phone the list and the editor are two screens: the list shows until one is picked. */}
        <nav aria-label="Roles" className={cx('min-w-0 lg:sticky lg:top-24 lg:self-start', roleId && 'hidden lg:block')}>
          {canEdit && (
            <NavLink
              to="/admin/staff/roles/new"
              className={({ isActive }) => cx(ADMIN_GHOST, 'mb-4 h-10 w-full gap-1.5 px-4', isActive && 'ring-flame/50')}
            >
              <Plus size={15} /> New role
            </NavLink>
          )}
          {list.length === 0 ? (
            <p className="text-[14px] leading-relaxed text-ink-3">No roles yet. Everyone is an owner, a manager or staff.</p>
          ) : (
            <ul>
              {list.map((r) => (
                <li key={r.id}>
                  <NavLink
                    to={`/admin/staff/roles/${r.id}`}
                    className={({ isActive }) =>
                      cx(
                        'relative flex flex-col gap-0.5 border-t border-hairline py-3.5 pr-2 pl-4 transition-colors first:border-t-0',
                        isActive ? 'bg-surface-2 text-ink' : 'text-ink-2 hover:text-ink',
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <span aria-hidden className={cx('absolute left-0 h-5 w-0.5 rounded-full bg-flame transition-opacity', isActive ? 'opacity-100' : 'opacity-0')} />
                        <span className="truncate text-[15.5px] font-semibold">{r.name}</span>
                        <span className="text-[13px] text-ink-3 tnum">
                          {peopleLabel(r.memberCount)} · {r.permissions.length} permissions
                        </span>
                      </>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          )}
        </nav>

        <div className={cx('min-w-0', !roleId && 'hidden lg:block')}>
          {roleId && (
            <Link to="/admin/staff/roles" className="mb-5 inline-flex items-center gap-1 text-[13px] font-semibold text-ink-3 transition-colors hover:text-ink lg:hidden">
              <ChevronLeft size={15} /> All roles
            </Link>
          )}
          {missing ? (
            <p className="py-10 text-[14px] text-ink-3">That role no longer exists.</p>
          ) : roleId === 'new' && !canEdit ? (
            <Navigate to="/admin/staff/roles" replace />
          ) : roleId ? (
            <RoleEditor key={selected?.id ?? 'new'} role={selected} holders={selected ? holders(selected.id) : []} canEdit={canEdit} onChanged={reloadAll} />
          ) : (
            <p className="max-w-[48ch] py-10 text-[14.5px] leading-relaxed text-ink-3">
              {list.length === 0 && canEdit ? 'Make your first role to get started.' : 'Pick a role to see what it allows.'}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function RoleEditor({ role, holders, canEdit, onChanged }: { role?: CustomRole; holders: StaffMember[]; canEdit: boolean; onChanged: () => void }) {
  const { allows } = useAuth();
  const navigate = useNavigate();
  const { pending, busy, run } = useCommand();
  const [name, setName] = useState(role?.name ?? '');
  const [perms, setPerms] = useState<Permission[]>(role?.permissions ?? []);
  const [start, setStart] = useState<'' | StaffRole>('');
  const [confirming, setConfirming] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const saveRef = useRef<() => void>(() => {});

  const nameOk = name.trim().length >= 2;
  const dirty = !role ? name.trim() !== '' || perms.length > 0 : name.trim() !== role.name || perms.length !== role.permissions.length || perms.some((p) => !role.permissions.includes(p));
  const guard = useUnsavedGuard(dirty);
  const canSave = canEdit && dirty && nameOk && !busy;

  const reset = () => {
    setName(role?.name ?? '');
    setPerms(role?.permissions ?? []);
    setStart('');
  };

  const save = () => {
    if (!canSave) return;
    const body = { name: name.trim(), permissions: perms };
    let createdId = '';
    void run(
      'save',
      async () => {
        if (role) await updateCustomRole(role.id, body);
        else createdId = (await createCustomRole(body)).id;
      },
      role ? 'Role saved' : `${body.name} created`,
    ).then((ok) => {
      if (!ok) return;
      onChanged();
      if (createdId) {
        guard.skip();
        navigate(`/admin/staff/roles/${createdId}`, { replace: true });
        return;
      }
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
    <div className="max-w-3xl animate-rise">
      <label className="sr-only" htmlFor="role-name">
        Role name
      </label>
      <input
        id="role-name"
        value={name}
        maxLength={40}
        disabled={!canEdit}
        placeholder="Name this role, e.g. Cashier"
        autoFocus={!role}
        onChange={(e) => setName(e.target.value)}
        className={cx(
          DISPLAY,
          'w-full border-b border-transparent bg-transparent pb-1 text-[clamp(26px,4vw,38px)] tracking-[-0.02em] outline-none transition-colors duration-200 placeholder:text-ink-4 enabled:hover:border-hairline-strong enabled:focus:border-flame-2',
        )}
      />
      {role && (
        <p className="mt-2 text-[13.5px] text-ink-3">
          {holders.length === 0 ? (
            'Nobody holds this role yet.'
          ) : (
            <>
              Held by{' '}
              {holders.map((m, i) => (
                <span key={m.id}>
                  {i > 0 && ', '}
                  <Link to={`/admin/staff/${m.id}`} className="font-semibold text-ink-2 underline decoration-hairline-strong underline-offset-4 hover:text-ink hover:decoration-flame">
                    {m.name}
                  </Link>
                </span>
              ))}
              . Changes reach them as soon as you save.
            </>
          )}
        </p>
      )}

      <div className="mt-8 grid gap-6">
        {!role && (
          <Field className="max-w-xs" label="Start from" hint="Fills in the ticks below. You can change any of them.">
            <Select<'' | StaffRole>
              value={start}
              onChange={(next) => {
                setStart(next);
                setPerms(next ? roleGrants(next).filter((p) => ON_CHECKLIST.has(p) && allows(p)) : []);
              }}
              options={STARTS}
            />
          </Field>
        )}

        <div>
          <p aria-live="polite" className="mb-3 text-[13.5px] text-ink-3 tnum">
            {perms.length} {perms.length === 1 ? 'permission' : 'permissions'} allowed
          </p>
          <PermissionChecklist
            value={new Set(perms)}
            disabled={!canEdit}
            onToggle={(p, on) => setPerms((list) => (on ? (list.includes(p) ? list : [...list, p]) : list.filter((x) => x !== p)))}
            locked={(p, on) => !on && !allows(p)}
          />
          {canEdit && <p className="mt-4 max-w-[60ch] text-[12.5px] leading-relaxed text-ink-4">You can only give permissions you hold yourself.</p>}
        </div>

        {canEdit && role && (
          <div className="border-t border-hairline pt-8">
            <h2 className={cx(DISPLAY, 'text-[22px]')}>Delete this role</h2>
            {confirming ? (
              <div className="mt-3 grid gap-3">
                <p className="max-w-[56ch] text-[14px] leading-relaxed text-ink-3">
                  {role.memberCount === 0
                    ? `Delete ${role.name}? Nobody holds it.`
                    : `Delete ${role.name}? ${role.memberCount === 1 ? 'One person goes' : `${role.memberCount} people go`} back to their base role, which can give them more or less than this one did.`}
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    className={cx(ADMIN_DANGER, 'h-10')}
                    onClick={() =>
                      void run('delete', () => deleteCustomRole(role.id), `${role.name} deleted`).then((ok) => {
                        if (!ok) return;
                        onChanged();
                        guard.leave('/admin/staff/roles');
                      })
                    }
                  >
                    {pending === 'delete' ? 'Deleting…' : 'Delete role'}
                  </button>
                  <button type="button" className={cx(ADMIN_GHOST, 'h-10')} onClick={() => setConfirming(false)}>
                    Keep it
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-3 flex flex-wrap items-center gap-4">
                <button type="button" className={ADMIN_DANGER} onClick={() => setConfirming(true)}>
                  Delete role
                </button>
                <p className="max-w-[44ch] text-[13.5px] leading-snug text-ink-3">People holding it go back to their base role.</p>
              </div>
            )}
          </div>
        )}
      </div>

      {guard.dialog}
      {canEdit && <SaveBar dirty={dirty} justSaved={justSaved} busy={busy} canSave={canSave} onSave={save} onDiscard={reset} />}
    </div>
  );
}
