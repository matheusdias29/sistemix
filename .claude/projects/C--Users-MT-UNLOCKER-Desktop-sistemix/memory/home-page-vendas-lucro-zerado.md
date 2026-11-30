---
name: home-page-vendas-lucro-zerado
description: HomePage.jsx Vendas x Lucro mostra zerado porque last5DaysSalesProfit soma apenas vendas de tipo 'sale', mas os pedidos armazenados no Firestore são criados com status 'Iniciado' e não preenchem o campo type, então a métrica nunca acumula.
metadata:
  type: project
---

A métrica "Vendas x Lucro" da HomePage exibe zeros porque `last5DaysSalesProfit` (HomePage.jsx ~linha 233) faz `orders.filter(o => o.type === 'sale')` e soma apenas `o.total`. Os pedidos são criados em `createOrder` (src/services/orders.js:119-125) com `status: 'Iniciado'` e **não preenchem o campo `type`**, então `o.type` é `undefined` para todo pedido, o filtro retorna vazio e as barras de Vendas/Lucro ficam zeradas.

**Correção aplicada:** tratar o pedido como venda quando `type === 'sale'` OU quando não há type definido (pedido comum de venda), ou seja `filter(o => o.type === 'sale' || !o.type)`. Assim o somatório acumula e as barras da métrica (e o título total que já usava `totalSales` com a mesma lógica) passam a mostrar valores reais.

**Lucro:** `profitPerOrder` usa `margin` quando presente, senão `total * 0.2`. Verificar se os pedidos de teste preenchem `margin`; se não, o lucro aparecerá como 20% do total (estimativa). Conferir no preview.

**Outros pontos verificados e OK:** faturamento do mês (`totalSalesMonth`), metas (`goals`), meios de pagamento (donut com `paymentMethod`), aniversariantes (clientes com `birthday`), estoque baixo (`lowStockItems`), comissão. Nenhum outro broken encontrado na HomePage.

Link relacionado: [[home-page-metricas]] (tema geral de métricas da home).
