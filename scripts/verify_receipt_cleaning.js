import { getCleanItemName } from '../src/lib/productNameUtils.js'

console.log('=================================================================')
console.log('TESTES DE VALIDAÇÃO: LIMPEZA DE PRECIFICAÇÃO NO RECIBO (SISTEMIX)')
console.log('=================================================================\n')

// Catálogo simulado de produtos
const mockCatalog = [
  {
    id: 'prod_samsung_a15',
    name: 'Tela Samsung A15',
    variationsData: [
      { name: 'Padrão', salePrice: 380 },
      { name: 'Lojista', salePrice: 350 },
      { name: 'Atacado', salePrice: 330 }
    ]
  },
  {
    id: 'prod_cabo_usbc',
    name: 'Cabo USB-C',
    variationsData: [
      { name: 'Lojista', salePrice: 20 },
      { name: 'Varejo', salePrice: 35 }
    ]
  },
  {
    id: 'prod_pelicula',
    name: 'Película 3D iPhone 13',
    variationsData: []
  }
]

// Configuração da loja simulada com tabelas de preço cadastradas em Produtos > Opções
const mockStore = {
  name: 'Sistemix Comércio',
  pricingConfig: {
    groups: [
      {
        key: 'P1',
        labels: ['Padrão', 'Lojista', 'Atacado', 'Técnico', 'Revenda']
      }
    ]
  }
}

// Casos de teste
const testCases = [
  {
    scenario: 'Caso 1: Venda nova com precificação diferente da padrão',
    item: {
      productId: 'prod_samsung_a15',
      name: 'Tela Samsung A15 - Lojista',
      variationName: 'Lojista',
      quantity: 1,
      price: 350,
      total: 350
    },
    expectedInternalDisplay: 'Tela Samsung A15 - Lojista',
    expectedReceiptDisplay: 'Tela Samsung A15'
  },
  {
    scenario: 'Caso 2: Venda antiga com precificação diferente da padrão (sem variationName no item)',
    item: {
      productId: 'prod_samsung_a15',
      name: 'Tela Samsung A15 - Atacado',
      quantity: 2,
      price: 330,
      total: 660
    },
    expectedInternalDisplay: 'Tela Samsung A15 - Atacado',
    expectedReceiptDisplay: 'Tela Samsung A15'
  },
  {
    scenario: 'Caso 3: Venda antiga via fallback de tabela de loja (store.pricingConfig)',
    item: {
      name: 'Bateria Xiaomi Redmi Note 11 - Técnico',
      quantity: 1,
      price: 120,
      total: 120
    },
    expectedInternalDisplay: 'Bateria Xiaomi Redmi Note 11 - Técnico',
    expectedReceiptDisplay: 'Bateria Xiaomi Redmi Note 11'
  },
  {
    scenario: 'Caso 4: Produto sem precificação especial',
    item: {
      productId: 'prod_pelicula',
      name: 'Película 3D iPhone 13',
      quantity: 1,
      price: 50,
      total: 50
    },
    expectedInternalDisplay: 'Película 3D iPhone 13',
    expectedReceiptDisplay: 'Película 3D iPhone 13'
  },
  {
    scenario: 'Caso 5: Produto com hífen legítimo no nome + precificação',
    item: {
      productId: 'prod_cabo_usbc',
      name: 'Cabo USB-C - Lojista',
      variationName: 'Lojista',
      quantity: 3,
      price: 20,
      total: 60
    },
    expectedInternalDisplay: 'Cabo USB-C - Lojista',
    expectedReceiptDisplay: 'Cabo USB-C'
  },
  {
    scenario: 'Caso 6: Item de serviço (em O.S. ou venda)',
    item: {
      name: 'Mão de Obra - Troca de Tela',
      quantity: 1,
      price: 150,
      total: 150
    },
    expectedInternalDisplay: 'Mão de Obra - Troca de Tela',
    expectedReceiptDisplay: 'Mão de Obra - Troca de Tela'
  }
]

let allPassed = true

testCases.forEach((tc, index) => {
  const internalName = tc.item.name
  const receiptName = getCleanItemName(tc.item, mockCatalog, mockStore)
  const lineTotal = tc.item.total ?? (tc.item.price * tc.item.quantity)

  const passInternal = internalName === tc.expectedInternalDisplay
  const passReceipt = receiptName === tc.expectedReceiptDisplay
  const passTotal = lineTotal === tc.item.total
  const passed = passInternal && passReceipt && passTotal

  if (!passed) allPassed = false

  console.log(`[${passed ? '✓ SUCESSO' : '✗ FALHA'}] ${tc.scenario}`)
  console.log(`  - Tela Interna (original): "${internalName}" (Esperado: "${tc.expectedInternalDisplay}")`)
  console.log(`  - Recibo Cliente (limpo):   "${receiptName}" (Esperado: "${tc.expectedReceiptDisplay}")`)
  console.log(`  - Qtd: ${tc.item.quantity} | Valor Un.: R$ ${tc.item.price.toFixed(2)} | Total: R$ ${lineTotal.toFixed(2)}`)
  console.log('-----------------------------------------------------------------')
})

console.log(`\nResultado Geral: ${allPassed ? 'TODOS OS 6 CASOS DE TESTE PASSARAM COM SUCESSO!' : 'FALHA EM ALGUNS CASOS'}`)
process.exit(allPassed ? 0 : 1)
