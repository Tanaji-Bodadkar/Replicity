'use strict';
// Settings: key and model for questions in plain words.
(function () {
  const { el } = A;
  A.settings.section({
    place: 31, icon: 'gear', title: 'API keys',
    build(c) {
      const { st } = c;
      const model = el('select.input', [['claude-opus-5-5', 'Claude Opus 5.5 (default)'], ['claude-sonnet-5-5', 'Claude Sonnet 5.5'], ['claude-haiku-5-5', 'Claude Haiku 5.5']].map(([m, l]) => el('option', { value: m, selected: m === st.aiModel }, l)));
      return {
        nodes: [el('div.grid2', c.keyField('anthropic', 'Anthropic API key (Ask Argus AI mode)', 'Paste Anthropic API key (sk-ant-…)', 'Anthropic'), el('div.field', el('label', 'AI model'), model))],
        patch: () => ({ aiModel: model.value }),
      };
    },
  });
})();
