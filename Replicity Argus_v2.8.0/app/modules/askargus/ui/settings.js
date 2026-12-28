'use strict';
// Settings: keys and model for questions in plain words.
(function () {
  const { el } = A, M = window.ArgusModels;
  A.settings.section({
    place: 31, icon: 'gear', title: 'API keys',
    build(c) {
      const { st } = c, option = m => el('option', { value: m.id, selected: m.id === st.aiModel }, m.name);
      // A model that was saved but is no longer in the list stays the chosen one.
      const own = M.LIST.some(m => m.id === st.aiModel) ? [] : [option({ id: st.aiModel, name: st.aiModel })];
      const model = el('select.input#setAiModel', own, M.PROVIDERS.map(p => el('optgroup', { label: `${p.name} (${p.company})` }, M.of(p.id).map(option))));
      return {
        nodes: [el('div.grid2', c.keyField('gemini', 'Gemini API key (Ask Argus)', 'Paste Gemini API key from Google AI Studio', 'Gemini'), c.keyField('anthropic', 'Anthropic API key (Ask Argus)', 'Paste Anthropic API key (sk-ant-…)', 'Anthropic')),
          el('div.field', el('label', 'Model for Ask Argus'), model),
          el('div.note', 'One key is enough. If the chosen model has no key, Ask Argus uses the default model of the key you have. A question is sent with a text summary of the project, without images. With a free Gemini key, Google may use what is sent to improve its products and people may read it: use a key with billing for confidential studies.')],
        patch: () => ({ aiModel: model.value }),
      };
    },
  });
})();
