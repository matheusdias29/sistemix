import { collection, collectionGroup, addDoc, query, where, getDocs, serverTimestamp, onSnapshot, orderBy, updateDoc, doc, getDoc, deleteDoc, limit, setDoc } from 'firebase/firestore'
import { db } from '../lib/firebase'
import { addStore, deleteStoresByOwner } from './stores'
import { computeStatusWithInvoices, getSubscription } from './subscriptions'
import { getInvoicesByOwner } from './invoices'
import { hashPassword, verifyPassword, isHashedPassword } from '../lib/password'

const usersCol = collection(db, 'users')

export async function computeOwnerBillingStatus(ownerId) {
  if (!ownerId) return 'ativo'
  const owner = await getOwner(ownerId)
  if (owner?.isentoMensalidade || owner?.isento) return 'ativo'
  const sub = await getSubscription(ownerId)
  if (!sub) return 'ativo'
  if (sub?.isentoMensalidade || sub?.isento) return 'ativo'
  const invoices = await getInvoicesByOwner(ownerId)
  return computeStatusWithInvoices(sub, invoices, null, owner)
}

export async function findUserByEmail(email){
  const q = query(usersCol, where('email', '==', email))
  const snap = await getDocs(q)
  if (snap.empty) return null
  const d = snap.docs[0]
  return { id: d.id, ...d.data() }
}

export async function getOwner(ownerId) {
  if (!ownerId) return null
  const ref = doc(db, 'users', ownerId)
  const d = await getDoc(ref)
  if (d.exists()) return { id: d.id, ...d.data() }
  return null
}

// Criação de usuário sem obrigatoriedade de storeId
export async function addUser(user){
  const passwordHash = user.password ? await hashPassword(user.password) : ''
  const data = {
    name: user.name ?? 'Usuário',
    email: user.email ?? '',
    password: passwordHash,
    whatsapp: user.whatsapp ?? '',
    isAdmin: user.isAdmin ?? false,
    isSeller: user.isSeller ?? false,
    isTech: user.isTech ?? false,
    allowDiscount: user.allowDiscount ?? false,
    active: user.active ?? true,
    isentoMensalidade: !!(user.isentoMensalidade || user.isento),
    isento: !!(user.isentoMensalidade || user.isento),
    role: user.role ?? '',
    // storeId pode existir nos dados, mas não é obrigatório
    storeId: user.storeId ?? '',
    // Permissões avançadas
    permissions: user.permissions ?? {},
    // Endereço
    cep: user.cep ?? '',
    address: user.address ?? '',
    number: user.number ?? '',
    neighborhood: user.neighborhood ?? '',
    city: user.city ?? '',
    state: user.state ?? '',

    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }
  const res = await addDoc(usersCol, data)
  if (data.isentoMensalidade) {
    try {
      const subRef = doc(db, 'subscriptions', res.id)
      await setDoc(subRef, {
        ownerId: res.id,
        isentoMensalidade: true,
        isento: true,
        computedStatus: 'ativo',
        updatedAt: serverTimestamp(),
      }, { merge: true })
    } catch {}
  }
  return res.id
}

export async function updateUser(id, partial){
  const ref = doc(db, 'users', id)
  const payload = { ...partial }
  if (payload.isentoMensalidade !== undefined) {
    payload.isento = !!payload.isentoMensalidade
  }
  // Nunca persiste senha em texto plano: se vier uma senha nova, grava o hash.
  if (typeof payload.password === 'string' && payload.password && !isHashedPassword(payload.password)) {
    payload.password = await hashPassword(payload.password)
  }
  await updateDoc(ref, { ...payload, updatedAt: serverTimestamp() })

  // Se a isenção de mensalidade foi alterada, sincroniza com o documento de assinatura do usuário
  if (payload.isentoMensalidade !== undefined) {
    try {
      const subRef = doc(db, 'subscriptions', id)
      await setDoc(subRef, {
        ownerId: id,
        isentoMensalidade: !!payload.isentoMensalidade,
        isento: !!payload.isentoMensalidade,
        computedStatus: payload.isentoMensalidade ? 'ativo' : 'ativo',
        updatedAt: serverTimestamp(),
      }, { merge: true })
    } catch (e) {
      console.warn('Erro ao sincronizar isenção com assinatura:', e)
    }
  }
}

// Escutar todos os usuários (sem filtro de loja)
export function listenUsers(callback, onError){
  const q = query(usersCol, orderBy('createdAt', 'desc'))
  return onSnapshot(q, (snap) => {
    const items = snap.docs.map(d => ({ id: d.id, ...d.data() }))
    callback(items)
  }, (err) => {
    console.error('listenUsers error', err)
    if (onError) onError(err)
  })
}

// SUB-USUÁRIOS sob o documento do dono (subcoleção "members")
export function listenSubUsers(ownerUserId, callback){
  const membersCol = collection(db, 'users', ownerUserId, 'members')
  const q = query(membersCol, orderBy('createdAt', 'desc'))
  return onSnapshot(q, (snap) => {
    const items = snap.docs.map(d => ({ id: d.id, ...d.data() }))
    callback(items)
  })
}

// Escutar um único usuário (dono ou membro) para atualizações em tempo real
export function listenUser(currentUser, callback) {
  if (!currentUser) return () => {}

  let ref
  if (currentUser.memberId) {
     // É um membro (subusuário)
     ref = doc(db, 'users', currentUser.ownerId, 'members', currentUser.memberId)
  } else {
     // É um dono (usuário raiz)
     ref = doc(db, 'users', currentUser.id)
  }

  return onSnapshot(ref, (snap) => {
     if (snap.exists()) {
        const data = snap.data()
        // Mescla dados atuais com atualizações do banco
        // IMPORTANTE: preserva storesAllAccess e storesAccess do usuário atual
        // para não sobrescrever campos indefinidos de membros legados
        // que não têm esses campos no Firestore (cadastros anteriores à feature)
        const preservedStoresAllAccess = currentUser.storesAllAccess
        const preservedStoresAccess = currentUser.storesAccess

        const updated = {
          ...currentUser,
          ...data,
          storesAllAccess: data.storesAllAccess !== undefined ? data.storesAllAccess : preservedStoresAllAccess,
          storesAccess: data.storesAccess !== undefined ? data.storesAccess : preservedStoresAccess,
        }
        callback(updated)
     }
  })
}

// Busca funcionário por email em TODAS as subcoleções users/*/members de uma vez.
// Antes: varria até 2000 donos e, para cada um, fazia outra query (N+1) — o que
// exigia índice na coleção `users`. Agora: uma única query de grupo de coleções,
// lê ~1 documento e não depende daquele índice.
export async function findMemberByEmail(email){
  const q = query(
    collectionGroup(db, 'members'),
    where('email', '==', email),
    limit(1)
  )
  const snap = await getDocs(q)
  if (snap.empty) return null
  const md = snap.docs[0]
  const ownerId = md.ref.parent.parent?.id || ''
  return { id: md.id, ownerId, ...md.data() }
}

export async function addSubUser(ownerUserId, user){
  const membersCol = collection(db, 'users', ownerUserId, 'members')
  const role = user.role ?? (user.isAdmin ? 'admin' : (user.isSeller ? 'manager' : 'staff'))
  const passwordHash = user.password ? await hashPassword(user.password) : ''
  const data = {
    name: user.name ?? 'Usuário',
    email: user.email ?? '',
    password: passwordHash,
    whatsapp: user.whatsapp ?? '',
    isSeller: !!user.isSeller,
    isTech: !!user.isTech,
    isAdmin: !!user.isAdmin,
    allowDiscount: !!user.allowDiscount,
    discountMaxPercent: user.unlimitedDiscount ? null : (typeof user.discountMaxPercent === 'number' ? user.discountMaxPercent : null),
    unlimitedDiscount: !!user.unlimitedDiscount,
    role,
    active: user.active ?? true,
    // Permissões avançadas
    permissions: user.permissions ?? {},
    // Acesso a Lojas (controle de permissão por loja — NOVA FEATURE
    storesAllAccess: user.storesAllAccess === true,
    storesAccess: Array.isArray(user.storesAccess) ? user.storesAccess.slice() : [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }
  const res = await addDoc(membersCol, data)
  return res.id
}

export async function updateSubUser(ownerUserId, id, partial){
  const { password, ...rest } = partial || {}
  const ref = doc(db, 'users', ownerUserId, 'members', id)
  await updateDoc(ref, { ...rest, updatedAt: serverTimestamp() })
}

export async function removeSubUser(ownerUserId, id){
  const ref = doc(db, 'users', ownerUserId, 'members', id)
  await deleteDoc(ref)
}

export async function deleteUser(id){
  if (!id) throw new Error('Usuário inválido')
  try {
    await deleteStoresByOwner(id)
  } catch (e) {
    // Continua tentando deletar o usuário mesmo se alguma loja falhar, mas loga o erro
    console.error('Erro ao excluir lojas do usuário:', e)
  }
  try {
    const subRef = doc(db, 'subscriptions', id)
    await deleteDoc(subRef)
  } catch (e) {
    console.error('Erro ao excluir assinatura do usuário:', e)
  }
  const ref = doc(db, 'users', id)
  await deleteDoc(ref)
}

// Alteração de senha para usuário dono
export async function changeOwnerPassword(userId, currentPassword, newPassword){
  if (!userId) throw new Error('Usuário inválido')
  const q = query(usersCol, where('__name__','==', userId))
  const snap = await getDocs(q)
  if (snap.empty) throw new Error('Usuário não encontrado')
  const d = snap.docs[0]
  const data = d.data()
  const ok = await verifyPassword(currentPassword, data?.password)
  if (!ok) throw new Error('Senha atual incorreta')
  const ref = doc(db, 'users', userId)
  await updateDoc(ref, { password: await hashPassword(newPassword), updatedAt: serverTimestamp() })
}

// Alteração de senha para subusuário (member)
export async function changeMemberPassword(ownerUserId, memberId, currentPassword, newPassword){
  if (!ownerUserId || !memberId) throw new Error('Usuário inválido')
  const membersCol = collection(db, 'users', ownerUserId, 'members')
  const q = query(membersCol, where('__name__','==', memberId))
  const snap = await getDocs(q)
  if (snap.empty) throw new Error('Usuário não encontrado')
  const d = snap.docs[0]
  const data = d.data()
  const ok = await verifyPassword(currentPassword, data?.password)
  if (!ok) throw new Error('Senha atual incorreta')
  const ref = doc(db, 'users', ownerUserId, 'members', memberId)
  await updateDoc(ref, { password: await hashPassword(newPassword), updatedAt: serverTimestamp() })
}

export async function updateUserPresence(uid, ownerId, isMember) {
  if (!uid) return
  const now = serverTimestamp()
  try {
    if (isMember && ownerId) {
      const ref = doc(db, 'users', ownerId, 'members', uid)
      await updateDoc(ref, { lastSeen: now })
    } else {
      const ref = doc(db, 'users', uid)
      await updateDoc(ref, { lastSeen: now })
    }
  } catch {}
}

export async function login(email, password){
  const emailTrim = String(email || '').trim()
  const pass = String(password || '')
  const owner = await findUserByEmail(emailTrim)
  if (owner) {
    const status = owner.status || (owner.active === false ? 'cancelado' : 'ativo')
    if (status === 'cancelado') throw new Error('Acesso cancelado')
    const ok = await verifyPassword(pass, owner.password)
    if (!ok) throw new Error('Senha incorreta')
    // Migração silenciosa: senha legada em texto plano passa a ser armazenada como hash
    if (owner.password && !isHashedPassword(owner.password)) {
      try { await updateUser(owner.id, { password: await hashPassword(pass) }) } catch {}
    }
    const billingStatus = await computeOwnerBillingStatus(owner.id)
    if (billingStatus === 'em_atraso') {
      if (owner.status !== 'em_atraso') {
        try { await updateUser(owner.id, { status: 'em_atraso', active: true }) } catch {}
      }
      owner.status = 'em_atraso'
    }
    if (owner.status === 'em_atraso' && billingStatus === 'ativo') {
      try { await updateUser(owner.id, { status: 'ativo', active: true }) } catch {}
      owner.status = 'ativo'
    }
    const { password: _pw, ...safeOwner } = owner
    return safeOwner
  }
  const member = await findMemberByEmail(emailTrim)
  if (member) {
    const status = member.status || (member.active === false ? 'cancelado' : 'ativo')
    if (status === 'cancelado') throw new Error('Acesso cancelado')
    const ok = await verifyPassword(pass, member.password)
    if (!ok) throw new Error('Senha incorreta')
    // Migração silenciosa do membro para senha hasheada
    if (member.password && !isHashedPassword(member.password)) {
      try {
        const ref = doc(db, 'users', member.ownerId, 'members', member.id)
        await updateDoc(ref, { password: await hashPassword(pass), updatedAt: serverTimestamp() })
      } catch {}
    }
    const billingStatus = await computeOwnerBillingStatus(member.ownerId)
    if (billingStatus === 'em_atraso') {
      try { await updateUser(member.ownerId, { status: 'em_atraso', active: true }) } catch {}
    }
    return {
      id: member.ownerId,
      ownerId: member.ownerId,
      memberId: member.id,
      name: member.name || 'Usuário',
      email: member.email || emailTrim,
      role: member.role || 'staff',
      isSeller: !!member.isSeller,
      isTech: !!member.isTech,
      isAdmin: !!member.isAdmin,
      active: member.active !== false,
      status: billingStatus === 'em_atraso' ? 'em_atraso' : (member.status || 'ativo'),
      permissions: member.permissions || {},
      // Acesso a Lojas (nova feature de permissão por loja)
      storesAllAccess: member.storesAllAccess === true,
      storesAccess: Array.isArray(member.storesAccess) ? member.storesAccess.slice() : [],
    }
  }
  throw new Error('Usuário não encontrado')
}
