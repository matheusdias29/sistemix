# admin-overview.md - Visão geral completa do sistema /admin

## Summary of fixes applied

### Item 6: Botão/aba Estoque em Produtos
- **Fixed**: `src/components/NewProductModal.jsx` line 1305
- Changed `onClick={isEdit ? ()=>setTab('estoque') : undefined}` to `onClick={()=>setTab('estoque')}`
- Estoque tab now works for both creating and editing products

### Item 6 continued: stockFinalPatch reference
- **Fixed**: `src/components/NewProductModal.jsx` lines 929-932
- Changed `stockFinalPatch.stock` → `finalPatchFromTx?.stock ?? finalStock`
- Fixed all three stock fields: stock, stockInitial, stockMin

### Item 7: Catálogo online - Save button and ativo/inativo switch
- **Fixed**: `src/components/CatalogPage.jsx`
- Added visible "Salvar alterações" button at bottom of form
- Button triggers confirmation dialog before saving
- Saves all catalog state: enabled, slug, outOfStock, banners, openingHours, openingDays, Whatsapp, message, showWarranty, showCondition
- Shows success alert after save

### Build verification
- `npm run build` completed successfully (2213 modules transformed, no errors)