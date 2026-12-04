import { HttpErrorResponse } from '@angular/common/http';
import { ResourceService } from '../../core/resources/resource.service';
import {
  isExpectedClientStatus,
  problemErrorCodes,
  unexpectedTraceId,
} from '../../shared/http/problem-details';

export type AdminFailureKind =
  | 'notFound'
  | 'cannotModerateAdmin'
  | 'cannotModerateSelf'
  | 'reasonRequired'
  | 'endInPast'
  | 'textRequired';

export type AdminFailure =
  | { readonly kind: AdminFailureKind }
  | { readonly kind: 'forbidden'; readonly traceId?: string }
  | { readonly kind: 'unexpected'; readonly traceId?: string };

const codeKinds: ReadonlyMap<string, AdminFailureKind> = new Map([
  ['cannotmoderateadmin', 'cannotModerateAdmin'],
  ['cannotmoderateself', 'cannotModerateSelf'],
  ['banreasonrequired', 'reasonRequired'],
  ['banendinpast', 'endInPast'],
  ['messagetextrequired', 'textRequired'],
]);

const failureLabels: Readonly<Record<AdminFailure['kind'], string>> = {
  forbidden: 'admin.errors.forbidden',
  notFound: 'admin.errors.notFound',
  cannotModerateAdmin: 'admin.errors.cannotModerateAdmin',
  cannotModerateSelf: 'admin.errors.cannotModerateSelf',
  reasonRequired: 'admin.errors.reasonRequired',
  endInPast: 'admin.errors.endInPast',
  textRequired: 'admin.errors.textRequired',
  unexpected: 'common.unexpectedError',
};

export function adminFailure(error: unknown): AdminFailure {
  if (error instanceof HttpErrorResponse && error.status === 404) return { kind: 'notFound' };

  if (error instanceof HttpErrorResponse && error.status === 400) {
    const kind = codeKindOf(error);

    if (kind !== null) return { kind };
  }

  const traceId = unexpectedTraceId(error);
  const kind =
    error instanceof HttpErrorResponse && error.status === 403 ? 'forbidden' : 'unexpected';

  return traceId === undefined ? { kind } : { kind, traceId };
}

export function isReportableAdminFailure(error: unknown, failure: AdminFailure): boolean {
  if (failure.kind === 'forbidden') return true;

  return failure.kind === 'unexpected' && !isExpectedClientStatus(error);
}

export function adminFailureTraceId(failure: AdminFailure | null): string | null {
  if (failure?.kind === 'forbidden' || failure?.kind === 'unexpected') {
    return failure.traceId ?? null;
  }

  return null;
}

export function adminErrorMessage(resources: ResourceService, failure: AdminFailure): string {
  return resources.translate(failureLabels[failure.kind]);
}

function codeKindOf(error: HttpErrorResponse): AdminFailureKind | null {
  for (const code of problemErrorCodes(error)) {
    const kind = codeKinds.get(code.toLowerCase());

    if (kind !== undefined) return kind;
  }

  return null;
}
