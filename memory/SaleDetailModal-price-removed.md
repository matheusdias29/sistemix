---
name: SaleDetailModal-price-removed
description: Removed system pricing from receipt items in SaleDetailModal per user request
metadata:
  type: project
---

Removed the `{money(p.total || (p.price * p.quantity))}` line from SaleDetailModal receipt product rendering (lines 520-522). The receipt now displays: product code (column 1), product name with quantity below (column 2), and total amount (column 3) without showing system-chosen price per unit after product names. ServiceOrderPrintModal already had correct layout and needed no changes.