// Teste rápido da função searchClientsQuick
import { searchClientsQuick } from './src/services/clients.js'

async function testarBusca() {
  try {
    // Teste 1: busca por número de telefone
    const resultado = await searchClientsQuick({ storeId: 'sua_loja_id', term: '981888888', maxResults: 5 })
    console.log('Resultado da busca:', resultado)
    console.log('Quantidade:', resultado.length)
  } catch (erro) {
    console.error('Erro:', erro.message)
  }
}

testarBusca()
