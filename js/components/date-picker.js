/**
 * Ledgexia Date Picker Component Helper
 */

export class DatePickerComponent {
  static attach(inputElement, options = {}) {
    if (!inputElement) return;
    inputElement.type = 'date';
    if (options.defaultToday && !inputElement.value) {
      inputElement.value = new Date().toISOString().split('T')[0];
    }
  }
}
