/**
 * Ledgexia Accessible Dropdown Popover Component
 */

export class Dropdown {
  static init() {
    document.addEventListener('click', (e) => {
      const trigger = e.target.closest('[data-dropdown-trigger]');
      if (trigger) {
        const targetId = trigger.getAttribute('data-dropdown-trigger');
        const menu = document.getElementById(targetId);
        if (menu) {
          menu.classList.toggle('hidden');
        }
      } else {
        // Close open dropdowns when clicking outside
        const openMenus = document.querySelectorAll('.dropdown-menu:not(.hidden)');
        openMenus.forEach(menu => {
          if (!menu.contains(e.target)) {
            menu.classList.add('hidden');
          }
        });
      }
    });
  }
}
