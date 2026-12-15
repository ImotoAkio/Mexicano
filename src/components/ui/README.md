# Design System Oficial — El Mexicano (`shadcn/ui`)

Base de componentes oficiais em `src/components/ui/`, calibrada na identidade **Comercial + Financeiro (El Mexicano)** e compatível com Light e Dark mode.

## Tokens Semânticos (`src/index.css`)

- **Superfícies:** `bg-background` (`#f6f3f0` / `#0c0a09` dark), `bg-card` (`#ffffff` / `#18181b` dark), `bg-muted`
- **Ação Primária:** `bg-primary` / `text-primary-foreground` (vinho institucional `#2b1120` no claro, `#f5b8d2` no escuro)
- **Destaque Suave:** `bg-accent` / `text-accent-foreground`
- **Semânticas:** `destructive`, `success`, `warning`
- **Bordas & Texto:** `border-border`, `border-input`, `text-foreground`, `text-muted-foreground`
- **Utilitário:** `cn(...)` sempre importado de `@/lib/utils`

## Componentes Disponíveis (`@/components/ui`)

- **Ações e Formulário:** `Button`, `Input`, `Textarea`, `Label`, `Select`, `Combobox`, `Switch`, `Checkbox`
- **Layout e Dados:** `Card*`, `PageHeader`, `KpiCard`, `Table*`, `Tabs*`, `Badge`, `Separator`, `Skeleton`, `EmptyState`
- **Overlays e Feedback:** `Dialog*`, `Sheet*`, `AlertDialog*`, `ConfirmDialog` (`useConfirm`), `Popover*`, `DropdownMenu*`, `Tooltip*`, `toast` (`sonner`)

## Regras para Novas Telas e Migração Incremental

1. **Proibido criar controles crus estilizados manualmente** (`<button>`, `<input>`, `<select>`, `<textarea>`, `<table>`): use os componentes de `@/components/ui`.
2. **Proibido usar `fixed inset-0`** para modais/drawers: use `Dialog` (modais centrados) ou `Sheet` (painéis laterais).
3. **Proibido usar `window.alert()` ou `window.confirm()`**: use `toast.success()` / `toast.error()` (de `sonner` ou `@/components/ui`) e `ConfirmDialog` / `useConfirm()`.
4. **Proibido usar `slate-*`, `gray-*` ou cores hex hardcoded** em novas telas: use os tokens semânticos (`bg-card`, `text-foreground`, `text-muted-foreground`, `border-border`, `bg-primary`).
5. **Ícones:** use exclusivamente `lucide-react`.
6. **Isolamento de CSS legado:** todos os componentes do kit possuem `data-slot="..."` para ignorar overrides legados de `html.dark` em `src/index.css`. Nunca remova `data-slot`.
