import type { H3Event } from 'h3'
// BitGo business verification (KYB) for US companies on the default US provider. The company fills it in on Aidi; it
// goes straight to BitGo, which decides. Steps: the company (one business identity, products Trade and Go Account),
// its people (one control person, and everyone owning 10% or more), the documents BitGo then asks for, and a final
// submission with the two account agreements. After approval, caasRefresh (bitgo-caas.ts) opens the Go Account.
// Aidi keeps only what it needs to show progress: names, roles, last four digits, document names. Every call is logged
// as [bitgo-caas].
const IDS = '/api/identity-service/v1/identities'
const DOCS = '/api/document-service/v1/documents'
const rc = () => useRuntimeConfig() as unknown as Record<string, string>
const A3: Record<string, string> = { US: 'USA', NG: 'NGA', GB: 'GBR', CA: 'CAN', GH: 'GHA', KE: 'KEN', ZA: 'ZAF', IN: 'IND', DE: 'DEU', FR: 'FRA' }
const a3 = (c: string) => A3[String(c).toUpperCase()] ?? String(c).toUpperCase()
export const KYB_STRUCTURES = ['corporationCAndS', 'llc', 'generalPartnership', 'partnershipLimitedAndLLP', 'soleProprietorship', 'trusts', 'privateInvestmentOrFoundation', 'specialPurposeVehicle', 'publiclyTraded', 'unincorporatedBusiness'] as const
export const KYB_TYPES = ['Other', 'Crypto Services', 'Money Services Business (MSB)', 'NBFI'] as const
const DOC_TYPES = /^[A-Za-z0-9]{2,60}$/
const MIME = /^(application\/pdf|image\/(jpeg|png|heic|heif|tiff))$/

type Person = { key: string; name: string; email: string; roles: string[]; pct: number | null; user: string; identity: string; assoc: string[]; last4: string | null }
type DocRec = { target: string; type: string; name: string; accepted: string | null; at: string }
type Req = { kind: string; name: string; status: string }
type Kyb = { identity?: string; company?: Record<string, string>; ein_last4?: string; people?: Person[]; docs?: DocRec[]; snap?: { products: { name: string; status: string }[]; reqs: Req[]; people: Record<string, { status: string; missing: Req[] }>; at: string }; submitted_at?: string; signed_by?: string }

async function kybOf(clientId: string) {
  const p = await providerRow(clientId, 'bitgo_caas')
  return { p, k: ((p?.detail ?? {}) as { kyb?: Kyb }).kyb ?? {} }
}
const save = (clientId: string, k: Kyb, status: string | null = null) => saveProvider(clientId, 'bitgo_caas', null, status, { kyb: k })

// What the company sees: progress only (no tax ids, no dates of birth).
export function kybView(k?: Kyb | null) {
  if (!k?.identity) return { started: false }
  const snap = k.snap
  const missing = (snap?.reqs ?? []).filter((r) => r.status === 'missing')
  const people = (k.people ?? []).map((x) => ({ key: x.key, name: x.name, email: x.email, roles: x.roles, pct: x.pct, last4: x.last4, status: snap?.people[x.identity]?.status ?? 'missingRequirements', missing: (snap?.people[x.identity]?.missing ?? []).filter((r) => r.status === 'missing') }))
  const ready = !!snap && snap.products.length > 0 && snap.products.every((x) => x.status === 'readyForSubmission') && !missing.length && people.some((x) => x.roles.includes('controlPerson')) && people.every((x) => !x.missing.length)
  return { started: true, company: k.company ?? null, ein_last4: k.ein_last4 ?? null, people, docs: (k.docs ?? []).map((d) => ({ target: d.target, type: d.type, name: d.name, at: d.at })), products: snap?.products ?? [], missing, ready, submitted_at: k.submitted_at ?? null, checked_at: snap?.at ?? null }
}

// Re-reads the business identity: product statuses, what BitGo still needs, and each person's status.
async function snapshot(clientId: string, k: Kyb) {
  if (!k.identity) return k
  const r = await caasCall<Record<string, any>>(IDS + '/' + k.identity)
  const people: Record<string, { status: string; missing: Req[] }> = {}
  for (const a of (r.associatedPeople ?? []) as Record<string, any>[]) {
    const prev = people[a.identityId]
    people[a.identityId] = { status: prev && prev.status !== 'readyForSubmission' ? prev.status : String(a.status ?? ''), missing: [...(prev?.missing ?? []), ...((a.missingRequirements ?? []) as Req[])] }
  }
  k.snap = { products: ((r.requestedProducts ?? []) as Record<string, string>[]).map((x) => ({ name: x.name!, status: x.status! })), reqs: (r.requirements ?? []) as Req[], people, at: new Date().toISOString() }
  await save(clientId, k)
  return k
}

// 1. The company: business identity, location and legal structure, then its details. Details BitGo does not take in
// this form come back as open requirements, which the company answers one by one (kybData).
export interface KybCompany { name: string; dba: string; ein: string; structure: string; btype: string; formed: string; website: string; about: string; street: string; city: string; state: string; zip: string; country: string; ops_country: string }
export async function kybCompany(clientId: string, c: KybCompany) {
  const { enterprise } = await caasEnterprise(clientId)
  const { k } = await kybOf(clientId)
  if (k.submitted_at) throw apiError('invalid', 'This has been submitted and can no longer be changed.')
  if (!k.identity) {
    const r = await caasCall<{ id: string }>(IDS, 'POST', { type: 'business', enterpriseId: enterprise, organizationId: rc().bitgoCaasOrgId, requestedProducts: [{ name: 'Trade', bitgoOrg: 'BitGo Trust' }, { name: 'Go Account', bitgoOrg: 'BitGo Trust' }] })
    k.identity = r.id
    await save(clientId, k, 'pending')
  }
  await caasCall(IDS + '/' + k.identity, 'PATCH', { business: { physicalBusinessAddress: { street1: c.street, city: c.city, subdivision: c.state, zip: c.zip, country: a3(c.country) }, legalEntityStructure: c.structure, primaryBusinessType: c.btype, incorporationCountryCode: a3(c.country), primaryOperationsCountryCode: a3(c.ops_country) } })
  const ein = c.ein.replace(/\D/g, '')
  const more: Record<string, unknown> = { businessName: c.name, einTinIdentificationNumber: ein || undefined, formationDate: c.formed || undefined, companyWebsiteAddress: c.website || undefined, descriptionBusinessActivities: c.about || undefined, dbaName: c.dba || undefined }
  await caasCall(IDS + '/' + k.identity, 'PATCH', { business: more }).catch((e) => console.log('[bitgo-caas] kyb details', (e as Error).message))
  k.company = { name: c.name, dba: c.dba, structure: c.structure, btype: c.btype, formed: c.formed, website: c.website, about: c.about, street: c.street, city: c.city, state: c.state, zip: c.zip, country: c.country, ops_country: c.ops_country }
  if (ein) k.ein_last4 = ein.slice(-4)
  await save(clientId, k)
  return kybView(await snapshot(clientId, k))
}

// An open data requirement on the business, answered as text (for example a mailing address or trading volume).
export async function kybData(clientId: string, name: string, value: string) {
  const { k } = await kybOf(clientId)
  if (!k.identity || k.submitted_at) throw apiError('invalid', 'Start with the company details.')
  if (!DOC_TYPES.test(name)) throw apiError('invalid', 'Unknown item.')
  await caasCall(IDS + '/' + k.identity, 'PATCH', { business: { [name]: value } })
  return kybView(await snapshot(clientId, k))
}

// 2. A person: a user in the company's BitGo account, their own identity (location first, then details), linked to
// the business as the control person and/or a beneficial owner. The SSN goes to BitGo only.
export interface KybPerson { first: string; last: string; email: string; birthdate: string; cc: string; phone: string; occupation: string; citizenship: string; residence: string; tax_id: string; pep: boolean; street: string; city: string; state: string; zip: string; control: boolean; pct: number }
export async function kybPerson(clientId: string, x: KybPerson) {
  const { enterprise } = await caasEnterprise(clientId)
  const { k } = await kybOf(clientId)
  if (!k.identity) throw apiError('invalid', 'Add the company details first.')
  if (k.submitted_at) throw apiError('invalid', 'This has been submitted and can no longer be changed.')
  const people = k.people ?? []
  if (x.control && people.some((p) => p.roles.includes('controlPerson'))) throw apiError('invalid', 'There can be only one control person. Remove the current one first.')
  if (!x.control && !(x.pct >= 10)) throw apiError('invalid', 'Add people who control the company or own 10% or more.')
  if (people.some((p) => p.email.toLowerCase() === x.email.toLowerCase())) throw apiError('invalid', 'This person is already added.')
  const tax = x.tax_id.replace(/\D/g, '')
  if (x.citizenship === 'US' && !/^\d{9}$/.test(tax)) throw apiError('invalid', 'Enter their 9-digit Social Security number.')
  const u = await caasCall<{ userId?: string; id?: string }>('/api/v2/organization/' + rc().bitgoCaasOrgId + '/enterprise/' + enterprise + '/user', 'POST', { email: x.email })
  const userId = String(u.userId ?? u.id ?? '')
  const ind = await caasCall<{ id: string }>(IDS, 'POST', { type: 'individual', userId, requestedProducts: [] })
  await caasCall(IDS + '/' + ind.id, 'PATCH', { individual: { countryOfResidence: a3(x.residence), countryOfCitizenship: a3(x.citizenship) } })
  const [y, m, d] = x.birthdate.split('-')
  await caasCall(IDS + '/' + ind.id, 'PATCH', { individual: {
    nameFirst: x.first, nameLast: x.last, email: x.email, birthdate: { month: m, day: d, year: y }, identificationNumber: tax || undefined,
    phoneNumber: { countryCode: x.cc.replace(/\D/g, '') || '1', phoneNumber: x.phone.replace(/\D/g, '') }, occupation: x.occupation,
    countryOfResidence: a3(x.residence), countryOfCitizenship: a3(x.citizenship), address: { street1: x.street, city: x.city, subdivision: x.state, zip: x.zip, country: a3(x.residence) }, politicallyExposedPerson: x.pep
  } })
  const roles: string[] = []; if (x.control) roles.push('controlPerson'); if (x.pct >= 10) roles.push('beneficialOwner')
  const r = await caasCall<Record<string, any>>(IDS + '/' + k.identity, 'PATCH', { associatedPeople: roles.map((role) => (role === 'beneficialOwner' ? { role, identityId: ind.id, percentageOwnership: x.pct } : { role, identityId: ind.id })) })
  const assoc = ((r.associatedPeople ?? []) as Record<string, string>[]).filter((a) => a.identityId === ind.id).map((a) => a.associatedPersonId!).filter(Boolean)
  people.push({ key: ind.id.slice(-12), name: x.first + ' ' + x.last, email: x.email, roles, pct: x.pct >= 10 ? x.pct : null, user: userId, identity: ind.id, assoc, last4: tax ? tax.slice(-4) : null })
  k.people = people
  await save(clientId, k)
  return kybView(await snapshot(clientId, k))
}

export async function kybRemovePerson(clientId: string, key: string) {
  const { k } = await kybOf(clientId)
  if (k.submitted_at) throw apiError('invalid', 'This has been submitted and can no longer be changed.')
  const p = (k.people ?? []).find((x) => x.key === key)
  if (!p || !k.identity) throw apiError('not_found', 'Not found', 404)
  for (const a of p.assoc) await caasCall(IDS + '/' + k.identity + '/associated-people/' + a, 'DELETE')
  k.people = (k.people ?? []).filter((x) => x.key !== key)
  k.docs = (k.docs ?? []).filter((d) => d.target !== key)
  await save(clientId, k)
  return kybView(await snapshot(clientId, k))
}

// 3. A document for the business (target 'business') or a person (their key): BitGo upload link, the file, verify,
// then attach to the identity (replacing an earlier one of the same type). Aidi does not keep the file.
export async function kybDoc(clientId: string, target: string, type: string, sub: string | null, f: { data: Buffer; mime: string; filename: string }) {
  const { k } = await kybOf(clientId)
  if (!k.identity) throw apiError('invalid', 'Add the company details first.')
  if (k.submitted_at) throw apiError('invalid', 'This has been submitted and can no longer be changed.')
  if (!DOC_TYPES.test(type)) throw apiError('invalid', 'Unknown document.')
  if (!MIME.test(f.mime)) throw apiError('bad_type', 'Upload a PDF, JPEG, PNG, HEIC or TIFF file.')
  if (f.data.length > 20 * 1024 * 1024) throw apiError('too_large', 'Files can be up to 20 MB.', 413)
  const identity = target === 'business' ? k.identity : (k.people ?? []).find((x) => x.key === target)?.identity
  if (!identity) throw apiError('not_found', 'Not found', 404)
  const d = await caasCall<{ documentId?: string; id?: string; files?: { uploadUrl: string }[] }>(DOCS, 'POST', { documentType: type })
  const docId = String(d.documentId ?? d.id ?? ''), url = d.files?.[0]?.uploadUrl
  if (!docId || !url) throw apiError('bitgo_error', 'The upload could not be started. Try again.', 502)
  const fd = new FormData(); fd.append('file', new Blob([new Uint8Array(f.data)], { type: f.mime }), f.filename || 'document')
  const up = await fetch(url, { method: 'POST', body: fd, signal: AbortSignal.timeout(60000) }).catch(() => null)
  console.log('[bitgo-caas] POST document upload', up?.status ?? 'no answer')
  if (!up?.ok) throw apiError('bitgo_error', 'The file could not be uploaded. Try again.', 502)
  await caasCall(DOCS + '/' + docId + '/verify', 'POST', {})
  const prev = (k.docs ?? []).find((x) => x.target === target && x.type === type && x.accepted)
  let accepted: string | null = null
  if (prev) await caasCall(IDS + '/' + identity + '/documents/' + prev.accepted, 'PUT', { documentId: docId, documentType: type })
  else {
    const r = await caasCall<{ acceptedDocuments?: { id: string }[]; rejectedDocuments?: unknown[] }>(IDS + '/' + identity + '/documents', 'POST', { documents: [{ documentId: docId, documentType: type, documentSubType: sub }] })
    if (!r.acceptedDocuments?.length) throw apiError('invalid', 'That document was not accepted. Check it is clear and current, and try again.')
    accepted = r.acceptedDocuments[0]!.id
  }
  k.docs = [...(k.docs ?? []).filter((x) => !(x.target === target && x.type === type)), { target, type, name: f.filename.replace(/[^\w .()-]/g, '').slice(0, 80) || 'document', accepted: accepted ?? prev?.accepted ?? null, at: new Date().toISOString() }]
  await save(clientId, k)
  return kybView(await snapshot(clientId, k))
}

// 4. Submit: only when BitGo reports everything ready. Final at BitGo; then the account agreements are signed with
// the date the company admin agreed.
export async function kybSubmit(clientId: string, userId: string) {
  const { p, k } = await kybOf(clientId)
  if (!k.identity || !p?.external_id) throw apiError('invalid', 'Add the company details first.')
  if (k.submitted_at) return kybView(k)
  const v = kybView(await snapshot(clientId, k))
  if (!('ready' in v) || !v.ready) throw apiError('invalid', 'A few items are still missing. They are listed above.')
  await caasCall(IDS + '/' + k.identity, 'PATCH', { finalizeSubmission: true })
  const at = new Date().toISOString()
  for (const contractType of ['master-agreement', 'distributed-custody-mic']) await caasCall('/api/v2/organization/' + rc().bitgoCaasOrgId + '/enterprise/' + p.external_id + '/contract', 'POST', { contractType, signedDate: at })
  k.submitted_at = at; k.signed_by = userId
  await saveProvider(clientId, 'bitgo_caas', null, 'pending', { kyb: k, kyc_status: 'in review' })
  return kybView(await snapshot(clientId, k))
}

// After submission: approved when every product is approved, declined when any is rejected.
export async function kybDecision(clientId: string): Promise<string> {
  const { k } = await kybOf(clientId)
  const s = await snapshot(clientId, k)
  const st = (s.snap?.products ?? []).map((x) => x.status)
  const out = st.length && st.every((x) => x === 'approved') ? 'approved' : st.includes('rejected') ? 'declined' : 'in review'
  await saveProvider(clientId, 'bitgo_caas', null, out === 'approved' ? 'active' : out === 'declined' ? 'rejected' : 'pending', { kyc_status: out })
  if (out !== 'in review') wmAlert(clientId, 'business verification ' + (out === 'approved' ? 'approved' : 'not approved') + ' by the custodian', [['Next', out === 'approved' ? 'Approve Aidi Money for the company' : 'Contact the company']])
  return out
}

// The actions behind the form (company admins on Aidi Business, or a business wealth client). JSON body.
export async function kybAct(event: H3Event, clientId: string, userId: string, b: Record<string, any>) {
  const a = String(b.action ?? '')
  const s = (k: string, n = 200) => String(b[k] ?? '').trim().slice(0, n)
  const done = (action: string, kyb: unknown) => audit({ event, actorUserId: userId, action: 'wm.' + action, objectType: 'wm_client', objectId: clientId }).then(() => ({ ok: true, kyb }))
  if (a === 'kyb_company') {
    const c: KybCompany = { name: s('name', 160), dba: s('dba', 160), ein: s('ein', 20), structure: s('structure', 40), btype: s('btype', 80), formed: s('formed', 10), website: s('website', 200), about: s('about', 600), street: s('street', 120), city: s('city', 60), state: s('state', 30), zip: s('zip', 12), country: s('country', 2).toUpperCase() || 'US', ops_country: s('ops_country', 2).toUpperCase() || 'US' }
    if (!c.name || !c.street || !c.city || !c.state || !c.zip || !(KYB_STRUCTURES as readonly string[]).includes(c.structure) || !(KYB_TYPES as readonly string[]).includes(c.btype)) throw apiError('invalid', 'Fill in every field.')
    if (c.country === 'US' && c.ein.replace(/\D/g, '').length !== 9) throw apiError('invalid', 'An EIN has 9 digits.')
    if (c.formed && !/^\d{4}-\d{2}-\d{2}$/.test(c.formed)) throw apiError('invalid', 'Check the formation date.')
    return done('kyb_company', await kybCompany(clientId, c))
  }
  if (a === 'kyb_person') {
    const x: KybPerson = { first: s('first', 60), last: s('last', 60), email: s('email', 160), birthdate: s('birthdate', 10), cc: s('cc', 5), phone: s('phone', 20), occupation: s('occupation', 80), citizenship: s('citizenship', 2).toUpperCase(), residence: s('residence', 2).toUpperCase() || 'US', tax_id: s('tax_id', 20), pep: !!b.pep, street: s('street', 120), city: s('city', 60), state: s('state', 30), zip: s('zip', 12), control: !!b.control, pct: Math.max(0, Math.min(100, Number(b.pct) || 0)) }
    if (!x.first || !x.last || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x.email) || !/^\d{4}-\d{2}-\d{2}$/.test(x.birthdate) || !x.phone || !x.occupation || !x.citizenship || !x.street || !x.city || !x.state || !x.zip) throw apiError('invalid', 'Fill in every field.')
    return done('kyb_person', await kybPerson(clientId, x))
  }
  if (a === 'kyb_person_remove') return done('kyb_person_remove', await kybRemovePerson(clientId, s('key', 20)))
  if (a === 'kyb_data') { const v = s('value', 600); if (!v) throw apiError('invalid', 'Enter an answer.'); return done('kyb_data', await kybData(clientId, s('name', 60), v)) }
  if (a === 'kyb_refresh') { const { k } = await kybOf(clientId); return { ok: true, kyb: kybView(k.identity ? await snapshot(clientId, k) : k) } }
  if (a === 'kyb_submit') {
    if (!b.agree) throw apiError('invalid', 'Tick to agree to the account agreements.')
    return done('kyb_submit', await kybSubmit(clientId, userId))
  }
  throw apiError('invalid', 'Unknown action.')
}

// The multipart upload behind the form: fields target, type, sub and file.
export async function kybUpload(event: H3Event, clientId: string, userId: string) {
  const parts = (await readMultipartFormData(event)) ?? []
  const field = (n: string) => parts.find((p) => p.name === n && !p.filename)?.data.toString('utf8').trim() ?? ''
  const f = parts.find((p) => p.name === 'file' && p.filename && p.data.length)
  if (!f) throw apiError('invalid', 'Choose a file.')
  const sub = field('sub')
  const kyb = await kybDoc(clientId, field('target').slice(0, 20), field('type').slice(0, 60), /^[a-z]{1,10}$/.test(sub) ? sub : null, { data: f.data, mime: f.type || '', filename: f.filename ?? 'document' })
  await audit({ event, actorUserId: userId, action: 'wm.kyb_doc', objectType: 'wm_client', objectId: clientId, detail: { type: field('type') } })
  return { ok: true, kyb }
}
