// Teste de geração de âncoras para busca de clientes
function normalizeNameSearchable(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, '')
    .trim()
}

console.log('=== Estratégia Correta: Buscar por Palavras + Prefix Match ===\n')

const casosTeste = [
  'INFORMAÇÕES',
  'TESTE',
  'DE',
  'DA',
  'SILVA',
  'INFO',
  'LOQUETE',
  'JOÃO SILVA'
]

const nomeBuscar = 'testedeinformacoes' // TESTE DE INFORMAÇÕES

for (const termo of casosTeste) {
  const normalized = normalizeNameSearchable(termo)
  console.log(`Buscando por: "${termo}"`)

  // Nova estratégia: buscar por palavras individuais (split por espaço antes de normalizar)
  const palavrasOriginal = termo.toLowerCase().trim().split(/\s+/)
  console.log(`  Palavras originais: ${JSON.stringify(palavrasOriginal)}`)

  for (const palavra of palavrasOriginal) {
    if (palavra.length < 2) continue
    const isPrefix = nomeBuscar.startsWith(palavra.toLowerCase())
    const isIncluded = nomeBuscar.includes(palavra.toLowerCase())
    console.log(`  Palavra "${palavra}": prefixMatch=${isPrefix}, includes=${isIncluded}`)
  }
  console.log('')
}

console.log('\n=== Exemplo Prático: Como funciona a busca correta ===')
console.log('Nome: "TESTE DE INFORMAÇÕES" → searchable: "testedeinformacoes"\n')
console.log('Busca "INFORMAÇÕES":')
console.log('  - Splita em palavras: ["informações"]')
console.log('  - Normaliza: "informacoes"')
console.log('  - Query: startAt("informacoes"), endAt("informacoes\\uf8ff")')
console.log('  - Resultado: NENHUM (porque "testedeinformacoes" não começa com "informacoes")')
console.log('  - CORRETO: Buscar também com include local OU fazer múltiplas queries\n')

console.log('Melhor abordagem:')
console.log('Para cada palavra do termo buscado:')
console.log('  1. Tenta prefix match via nameSearchable (encontra nomes que começam com a palavra)')
console.log('  2. Tenta query com "in" + campo texto (se houver campo indexado)')
console.log('  3. NO MÁXIMO, faz fallback local SE HOUVER POUCOS CLIENTES NA LOJA\n')

console.log('Para 200+ clientes, a melhor opção é gerar múltiplas queries de prefixo')
console.log('em POSIÇÕES estraténcias: test + teste + tested → encontrar testes...')
