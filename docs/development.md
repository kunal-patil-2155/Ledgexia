# Ledgexia Development Guidelines & Code Standards

## Code Standards

1. **No Frameworks**: Use standard DOM APIs (`document.querySelector`, `addEventListener`, `createElement`).
2. **ES Modules**: Always export modular classes/functions with explicit `.js` extensions in import statements.
3. **CSS Design Tokens**: Never hardcode colors or margins repeatedly. Use `var(--color-brand-500)`, `var(--space-4)`, etc.
4. **Accessibility**: Always include `aria-label`, visible focus rings, and proper keyboard support.
