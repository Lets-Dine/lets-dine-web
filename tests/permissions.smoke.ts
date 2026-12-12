import assert from 'node:assert/strict';
import { PERMISSION_GROUPS, can, roleGrants } from '../src/domain/permissions';

// A bare role behaves as before.
assert.equal(can('STAFF', 'orders:advance'), true);
assert.equal(can('STAFF', 'ledger:manage'), false);
assert.equal(can('MANAGER', 'finance:view'), true);
assert.equal(can('STAFF', 'finance:view'), false);

// A resolved list replaces the base role's, including the Finance alias.
const cashier = { role: 'STAFF' as const, permissions: ['orders:view', 'ledger:view', 'ledger:manage'] as const };
assert.equal(can({ ...cashier, permissions: [...cashier.permissions] }, 'ledger:manage'), true);
assert.equal(can({ ...cashier, permissions: [...cashier.permissions] }, 'finance:view'), true);
assert.equal(can({ ...cashier, permissions: [...cashier.permissions] }, 'orders:advance'), false);

// An owner is never narrowed.
assert.equal(can({ role: 'OWNER', permissions: [] }, 'billing:manage'), true);

// The editor offers exactly what the server knows: every owner permission except the UI-only alias, each once.
const offered = PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => i.permission));
assert.equal(new Set(offered).size, offered.length);
assert.deepEqual([...offered].sort(), roleGrants('OWNER').filter((p) => p !== 'finance:view').sort());
console.log('permissions ok');
