import { useEffect, useState } from 'react';
import { clearServiceRequest, listServiceRequests, subscribeToServiceRequests } from '../../api/staff';
import type { ServiceKind, ServiceRequest } from '../../domain/types';
import { playNewOrderSound } from '../../platform/sound';
import { useStaff } from '../../state/AuthContext';
import { useToast } from '../../state/ToastContext';
import { Bell, Receipt } from '../icons';
import { relativeTime } from '../time';

// Initial load happens once per signed-in branch session; toggling POS mode remounts this component without re-fetching.
let cachedKey = '';
let cachedRequests: ServiceRequest[] = [];

function mergeRequest(prev: ServiceRequest[], next: ServiceRequest): ServiceRequest[] {
  const rest = prev.filter((r) => r.sessionId !== next.sessionId);
  return next.waiterCalledAt || next.billRequestedAt ? [...rest, next] : rest;
}

/**
 * Diners at a table asking for a waiter or the bill. Read once on initial app load;
 * afterwards only `service.requested` socket events update it. Nothing renders while nobody is asking.
 */
export function ServiceRequests() {
  const staff = useStaff();
  const sessionKey = `${staff.id}:${staff.branchId ?? ''}`;
  const toast = useToast();
  const [requests, setRequests] = useState<ServiceRequest[]>(() => (cachedKey === sessionKey ? cachedRequests : []));

  useEffect(() => {
    let alive = true;
    if (cachedKey !== sessionKey) {
      cachedKey = sessionKey;
      cachedRequests = [];
      listServiceRequests()
        .then((rows) => {
          if (cachedKey !== sessionKey) return;
          cachedRequests = rows;
          if (alive) setRequests(rows);
        })
        .catch(() => {
          /* socket events still populate new requests */
        });
    }
    const leave = subscribeToServiceRequests((next) => {
      const old = cachedRequests.find((r) => r.sessionId === next.sessionId);
      // Sound only for a genuinely newer ask — clearing one of two must not ring again.
      if ((next.waiterCalledAt ?? '') > (old?.waiterCalledAt ?? '') || (next.billRequestedAt ?? '') > (old?.billRequestedAt ?? '')) {
        playNewOrderSound();
      }
      cachedRequests = mergeRequest(cachedRequests, next);
      if (alive) setRequests(cachedRequests);
    }, () => {});
    return () => {
      alive = false;
      leave();
    };
  }, [sessionKey]);

  const clear = (sessionId: string, kind: ServiceKind) => {
    clearServiceRequest(sessionId, kind)
      .then((next) => {
        cachedRequests = mergeRequest(cachedRequests, next);
        setRequests(cachedRequests);
      })
      .catch((e: Error) => {
        toast(e.message);
      });
  };

  if (requests.length === 0) return null;

  return (
    <ul className="mb-5 flex flex-col gap-2" aria-label="Diners asking for service">
      {requests.flatMap((r) =>
        (['waiter', 'bill'] as const)
          .filter((kind) => (kind === 'waiter' ? r.waiterCalledAt : r.billRequestedAt))
          .map((kind) => (
            <li
              key={`${r.sessionId}:${kind}`}
              className="flex items-center gap-3 rounded-2xl bg-flame/10 px-4 py-3 ring-1 ring-flame/30 ring-inset"
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-flame text-white" aria-hidden>
                {kind === 'waiter' ? <Bell size={16} /> : <Receipt size={16} />}
              </span>
              <span className="min-w-0 flex-1 leading-tight">
                <b className="block truncate text-[15px] font-bold">
                  {r.label} {kind === 'waiter' ? 'is calling a waiter' : 'wants the bill'}
                </b>
                <span className="text-[12.5px] text-ink-3">{relativeTime((kind === 'waiter' ? r.waiterCalledAt : r.billRequestedAt) as string)}</span>
              </span>
              <button
                type="button"
                onClick={() => clear(r.sessionId, kind)}
                className="h-9 shrink-0 rounded-full bg-flame px-4 text-[13.5px] font-bold text-white transition-move active:scale-95"
              >
                {kind === 'waiter' ? 'On my way' : 'Bill brought'}
              </button>
            </li>
          )),
      )}
    </ul>
  );
}
