const HOUR = 3600000;
const DAY = 24 * HOUR;

// Called only inside the same transaction that creates the OTP challenge.
// Reservations count even if delivery fails: a provider failure may be ambiguous.
export function reservePortalMail(root, key, time) {
  const quota = root.portalMailQuota ||= {deliveries:[], recipients:{}};
  quota.deliveries = (quota.deliveries || []).filter(entry => entry.at > time - HOUR);
  quota.recipients ||= {};
  for (const [recipient, timestamps] of Object.entries(quota.recipients)) {
    const recent = timestamps.filter(at => at > time - DAY);
    if (recent.length) quota.recipients[recipient] = recent;
    else delete quota.recipients[recipient];
  }
  const recipient = quota.recipients[key] || [];
  if (recipient.length >= 10 || recipient.filter(at => at > time - HOUR).length >= 3) return false;
  const repeat = recipient.length > 0;
  // Repeats share only 40 slots, leaving 60 of the 100 hourly slots for
  // destinations with no reservation in the preceding day.
  if (quota.deliveries.length >= 100 || (repeat && quota.deliveries.filter(entry => entry.repeat).length >= 40)) return false;

  // Preserve already-spent capacity when upgrading from the old fixed window.
  // Keep this cap during rolling deployments so older writers also see usage.
  root.portalMailBudget ||= {start:time, count:0};
  if (time - root.portalMailBudget.start >= HOUR) root.portalMailBudget = {start:time, count:0};
  if (root.portalMailBudget.count >= 100) return false;
  root.portalMailBudget.count++;
  quota.deliveries.push({at:time, repeat});
  quota.recipients[key] = [...recipient, time];
  return true;
}
