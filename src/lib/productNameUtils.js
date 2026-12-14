/**
 * Utilitário para obtenção do nome limpo de produto para exibição em recibos e comprovantes,
 * removendo sufixos de precificação (tabela de preço/variação), sem afetar hífens legítimos
 * do nome do produto (ex: "USB-C", "Wi-Fi") ou itens de serviço.
 */
export function getCleanItemName(item, products = [], store = null) {
  if (!item || !item.name) return ''
  const fullName = String(item.name).trim()

  // 1. Se o item possui variationName / variation / variacao / variationRawName explicitamente
  const variationName = String(
    item.variationName ||
    item.variation ||
    item.variacao ||
    item.variationRawName ||
    ''
  ).trim()

  if (variationName) {
    const escaped = variationName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const regex = new RegExp('\\s*-\\s*' + escaped + '$', 'i')
    if (regex.test(fullName)) {
      return fullName.replace(regex, '').trim()
    }
  }

  // 2. Se temos catálogo de produtos, buscar o produto original
  const prodId = item.productId || item.originalId || item.id
  if (prodId && Array.isArray(products) && products.length > 0) {
    const orig = products.find(p => String(p.id) === String(prodId) || String(p.originalId) === String(prodId))
    if (orig) {
      // 2a. Se o produto tem nome cadastrado e o fullName começa com ele seguido de ' - '
      const origName = String(orig.name || '').trim()
      if (origName && fullName.startsWith(origName)) {
        const remainder = fullName.slice(origName.length).trim()
        if (remainder.startsWith('-')) {
          const suffix = remainder.replace(/^-\s*/, '').trim()
          // Verificar se esse sufixo é uma variação cadastrada do produto
          if (Array.isArray(orig.variationsData)) {
            const hasVar = orig.variationsData.some(v =>
              String(v.name || v.label || '').trim().toLowerCase() === suffix.toLowerCase()
            )
            if (hasVar) return origName
          }
        }
      }

      // 2b. Se o produto tem variações cadastradas, testar cada uma como sufixo
      if (Array.isArray(orig.variationsData)) {
        for (const v of orig.variationsData) {
          const vName = String(v.name || v.label || '').trim()
          if (vName) {
            const escaped = vName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
            const r = new RegExp('\\s*-\\s*' + escaped + '$', 'i')
            if (r.test(fullName)) {
              return fullName.replace(r, '').trim()
            }
          }
        }
      }
    }
  }

  // 3. Fallback para vendas antigas: verificar se o sufixo corresponde a uma tabela de preços conhecida da loja
  if (store && store.pricingConfig && Array.isArray(store.pricingConfig.groups)) {
    for (const group of store.pricingConfig.groups) {
      if (Array.isArray(group.labels)) {
        for (const label of group.labels) {
          const lName = String(label || '').trim()
          if (lName) {
            const escaped = lName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
            const r = new RegExp('\\s*-\\s*' + escaped + '$', 'i')
            if (r.test(fullName)) {
              return fullName.replace(r, '').trim()
            }
          }
        }
      }
    }
  }

  // Se não encontrar nenhuma precificação correspondente, preserva o nome original intacto
  return fullName
}
