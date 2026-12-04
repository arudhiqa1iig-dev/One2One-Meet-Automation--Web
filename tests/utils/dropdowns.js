// @ts-check
async function openComboboxByPlaceholder(page, placeholderText) {
  const placeholder = page.getByText(placeholderText, { exact: true });
  const id = await placeholder.getAttribute('id');
  const input = page.locator(`#${id.replace('-placeholder', '-input')}`);
  await input.click();
  return input;
}

async function pickOption(page, optionText, { exact = true } = {}) {
  await page.locator('.react-select__menu').getByText(optionText, { exact }).click();
}

async function pickFirstOption(page) {
  await page.locator('.react-select__menu').getByRole('option').first().click();
}

module.exports = { openComboboxByPlaceholder, pickOption, pickFirstOption };
