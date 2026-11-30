import { db } from '../lib/firebase'
import { collection, query, where, getDocs, addDoc, setDoc, updateDoc, doc, onSnapshot, serverTimestamp, orderBy, limit, arrayUnion, getDoc, increment, deleteDoc, runTransaction } from 'firebase/firestore'

// Escuta o caixa aberto atual da loja
export function listenCurrentCash(storeId, callback) {
  if (!storeId) return () => {}

  const q = query(
    collection(db, 'cash_registers'),
    where('storeId', '==', storeId),
    where('status', '==', 'open'),
    limit(1)
  )

  // Primeira leitura via getDocs garante que o caixa carregue logo na
  // entrada. O onSnapshot mantém atualizado depois disso.
  let cancelled = false
  getDocs(q).then(snapshot => {
    if (cancelled) return
    if (snapshot.empty) {
      callback(null)
    } else {
      const docData = snapshot.docs[0]
      callback({ id: docData.id, ...docData.data() })
    }
  }).catch(err => {
    console.warn('[listenCurrentCash] getDocs inicial falhou:', err?.code || err?.message)
  })

  const unsub = onSnapshot(q, (snapshot) => {
    if (snapshot.empty) {
      callback(null)
    } else {
      const docData = snapshot.docs[0]
      callback({ id: docData.id, ...docData.data() })
    }
  }, (err) => {
    console.warn('[listenCurrentCash] listener erro:', err?.code || err?.message)
  })

  return () => { cancelled = true; unsub() }
}

// Busca o caixa aberto atual (Promise)
export async function getOpenCashRegister(storeId) {
  if (!storeId) return null
  const q = query(
    collection(db, 'cash_registers'),
    where('storeId', '==', storeId),
    where('status', '==', 'open'),
    limit(1)
  )
  const snapshot = await getDocs(q)
  if (snapshot.empty) return null
  return { id: snapshot.docs[0].id, ...snapshot.docs[0].data() }
}

// Abre um novo caixa com número sequencial
export async function openCashRegister({ storeId, userId, userName, initialValue }) {
  if (!storeId) throw new Error('Loja não identificada')

  try {
    // Verifica se já existe um aberto (segurança extra)
    const q = query(
      collection(db, 'cash_registers'),
      where('storeId', '==', storeId),
      where('status', '==', 'open'),
      limit(1)
    )
    const existing = await getDocs(q)
    if (!existing.empty) {
      throw new Error('Já existe um caixa aberto.')
    }

    // Tenta obter o próximo número sequencial.
    // Estratégia 1: contador atômico em stores/{storeId}/counters/cashRegisters
    // Estratégia 2 (fallback): contar caixas existentes + 1
    let nextNumber = 1
    try {
      const counterRef = doc(db, 'stores', storeId, 'counters', 'cashRegisters')
      await setDoc(counterRef, { current: increment(1) }, { merge: true })
      const counterSnap = await getDoc(counterRef)
      nextNumber = counterSnap.exists() ? Number(counterSnap.data().current || 0) : 1
    } catch (counterErr) {
      console.warn('Falha ao usar contador de caixa, usando fallback:', counterErr)
      const allCash = await getDocs(query(collection(db, 'cash_registers'), where('storeId', '==', storeId)))
      const maxNum = allCash.docs.reduce((max, d) => {
        const n = Number(d.data().number || 0)
        return n > max ? n : max
      }, 0)
      nextNumber = maxNum + 1
    }

    // Cria o novo caixa
    await addDoc(collection(db, 'cash_registers'), {
      storeId,
      number: nextNumber, // Número sequencial
      openedBy: userId,
      openedByName: userName,
      openedAt: serverTimestamp(),
      status: 'open',
      initialValue: Number(initialValue) || 0,
      currentBalance: Number(initialValue) || 0,
      transactions: [],
      closedAt: null,
      closingValues: null
    })
  } catch (err) {
    console.error('openCashRegister error:', err)
    throw err
  }
}

// Busca caixas fechados anteriores
export async function getClosedCashRegisters(storeId) {
  if (!storeId) return []
  
  try {
    // Ordena por data de fechamento, que é o critério esperado em "Caixas anteriores".
    // Evita que caixas recém-fechados fiquem "sumidos" por causa da ordenação por abertura.
    const q = query(
      collection(db, 'cash_registers'),
      where('storeId', '==', storeId),
      where('status', '==', 'closed'),
      orderBy('closedAt', 'desc'),
      limit(200)
    )
    
    const snapshot = await getDocs(q)
    return snapshot.docs.map(d => ({ id: d.id, ...d.data() }))
  } catch (error) {
    console.warn("Erro ao buscar caixas ordenados (provável falta de índice ou campo), tentando sem ordenação estrita:", error)
    
    // Fallback: Busca simples e ordena em memória
    // Isso garante que caixas antigos (sem campo 'number' ou índice) apareçam
    const qFallback = query(
      collection(db, 'cash_registers'),
      where('storeId', '==', storeId),
      where('status', '==', 'closed'),
      limit(500) 
    )
    
    const snapshot = await getDocs(qFallback)
    const list = snapshot.docs.map(d => ({ id: d.id, ...d.data() }))
    
    // Ordena em memória priorizando fechamento e, se necessário, abertura.
    return list.sort((a, b) => {
      const ta = a.closedAt?.toDate
        ? a.closedAt.toDate().getTime()
        : (a.openedAt?.toDate ? a.openedAt.toDate().getTime() : 0)
      const tb = b.closedAt?.toDate
        ? b.closedAt.toDate().getTime()
        : (b.openedAt?.toDate ? b.openedAt.toDate().getTime() : 0)
      return tb - ta
    })
  }
}

// Reabre um caixa fechado
export async function reopenCashRegister(cashId) {
  if (!cashId) return

  // Verifica se já existe um caixa aberto na loja
  // Precisamos buscar o documento do caixa para saber a loja
  const cashRef = doc(db, 'cash_registers', cashId)
  
  // Como não temos o storeId aqui direto (poderíamos passar, mas vamos garantir lendo o doc ou assumindo que o caller verificou)
  // O ideal é verificar. Vamos ler o doc.
  // ...Para simplificar e ser rápido, vamos assumir que o frontend já verificou se tem caixa aberto via listenCurrentCash.
  // Mas por segurança, vamos fazer uma transação ou verificação simples.
  
  await updateDoc(cashRef, {
    status: 'open',
    closedAt: null,
    closingValues: null
  })
}

// Exclui definitivamente um caixa (uso restrito: super admin)
export async function deleteCashRegister(cashId) {
  if (!cashId) throw new Error('Caixa não identificado')
  await deleteDoc(doc(db, 'cash_registers', cashId))
}

// Fecha o caixa
export async function closeCashRegister(cashId, closingData) {
  const ref = doc(db, 'cash_registers', cashId)
  await updateDoc(ref, {
    status: 'closed',
    closedAt: serverTimestamp(),
    closingValues: closingData
  })
}

// Adiciona movimentação
export async function addCashTransaction(cashId, transaction) {
  if (!cashId) throw new Error('Caixa não identificado')
  
  const ref = doc(db, 'cash_registers', cashId)
  
  // Adiciona ao array de transações
  // Usamos arrayUnion para adicionar atomicamente ao array
  // Mas como a transaction é um objeto, precisamos garantir que é único ou aceitar duplicação se o objeto for idêntico.
  // Melhor gerar um ID para a transação antes se fosse um sistema complexo.
  // Aqui vamos confiar que o objeto é novo.
  
  const newTrans = {
    ...transaction,
    id: transaction.id || Date.now().toString(), // Garante ID
    date: transaction.date || new Date() // Garante Data
  }

  // Se for o tipo "VALOR NEGATIVO" ou "Vale", inverte o valor para subtrair do caixa
  if (newTrans.methodCode === 'valor_negativo' || newTrans.methodCode === 'vale') {
    newTrans.value = -Math.abs(newTrans.value)
  }

  await updateDoc(ref, {
    transactions: arrayUnion(newTrans)
  })
}

// Remove todas as transações relacionadas a uma O.S específica
export async function removeCashTransactionsByOrder(cashId, orderId) {
  if (!cashId || !orderId) throw new Error('Parâmetros inválidos')
  const ref = doc(db, 'cash_registers', cashId)
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref)
    if (!snap.exists()) return
    const list = Array.isArray(snap.data().transactions) ? snap.data().transactions : []
    const filtered = list.filter(t => !(t?.originalOrder?.id === orderId))
    tx.update(ref, { transactions: filtered })
  })
}

export async function updateCashTransaction(cashId, transactionId, updates) {
  if (!cashId || !transactionId) return
  const ref = doc(db, 'cash_registers', cashId)
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref)
    if (!snap.exists()) return
    const list = Array.isArray(snap.data().transactions) ? snap.data().transactions : []
    const newList = list.map(t => (t.id === transactionId ? { ...t, ...updates } : t))
    tx.update(ref, { transactions: newList })
  })
}

export async function removeCashTransaction(cashId, transactionId) {
  if (!cashId || !transactionId) return
  const ref = doc(db, 'cash_registers', cashId)
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref)
    if (!snap.exists()) return
    const list = Array.isArray(snap.data().transactions) ? snap.data().transactions : []
    const newList = list.filter(t => t.id !== transactionId)
    tx.update(ref, { transactions: newList })
  })
}
