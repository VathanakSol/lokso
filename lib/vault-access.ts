type Grant = { id: string; role: string; keyVersion: number };
export type Access = { grants: Grant[]; validFor: number };

export function accessWindow(
  spaces: (Grant & { expiresAt: Date | null })[],
  sessionEnd: Date,
  now = Date.now(),
): Access {
  let end = sessionEnd.getTime();
  const grants = spaces.map(({ id, role, keyVersion, expiresAt }) => {
    if (expiresAt) end = Math.min(end, expiresAt.getTime());
    return { id, role, keyVersion };
  });
  return { grants, validFor: end - now };
}

export function lostAccess(previous: Access, next: Access) {
  const current = new Map(next.grants.map((grant) => [grant.id, grant]));
  return previous.grants.some(({ id, role, keyVersion }) => {
    const grant = current.get(id);
    return !grant || grant.role !== role || grant.keyVersion !== keyVersion;
  });
}
