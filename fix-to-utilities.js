const fs = require('fs');
const path = require('path');

// Mapping from arbitrary values to utility class names
const replacements = [
  // Backgrounds
  { from: 'bg-[var(--color-bg-primary)]', to: 'bg-bg-primary' },
  { from: 'bg-[var(--color-bg-secondary)]', to: 'bg-bg-secondary' },
  { from: 'bg-[var(--color-bg-tertiary)]', to: 'bg-bg-tertiary' },
  { from: 'bg-[var(--color-bg-hover)]', to: 'bg-bg-hover' },
  { from: 'bg-[var(--color-bg-input)]', to: 'bg-bg-input' },
  { from: 'bg-[var(--color-bg-code)]', to: 'bg-bg-code' },
  { from: 'bg-[var(--color-bg-badge)]', to: 'bg-bg-badge' },
  { from: 'bg-[var(--color-bg-badge-dark)]', to: 'bg-bg-badge-dark' },
  { from: 'bg-[var(--color-bg-card-hover)]', to: 'bg-bg-card-hover' },
  { from: 'bg-[var(--color-bg-focus)]', to: 'bg-bg-focus' },
  { from: 'bg-[var(--color-brand-primary)]', to: 'bg-brand-primary' },
  { from: 'bg-[var(--color-brand-primary-hover)]', to: 'bg-brand-primary-hover' },
  { from: 'bg-[var(--color-brand-light)]', to: 'bg-brand-light' },
  { from: 'bg-[var(--color-brand-text)]', to: 'bg-brand-text' },
  { from: 'bg-[var(--color-border-secondary)]', to: 'bg-border-secondary' },
  { from: 'bg-[var(--color-border-tertiary)]', to: 'bg-border-tertiary' },

  // Text colors
  { from: 'text-[var(--color-text-primary)]', to: 'text-text-primary' },
  { from: 'text-[var(--color-text-secondary)]', to: 'text-text-secondary' },
  { from: 'text-[var(--color-text-tertiary)]', to: 'text-text-tertiary' },
  { from: 'text-[var(--color-text-muted)]', to: 'text-text-muted' },
  { from: 'text-[var(--color-text-inverse)]', to: 'text-text-inverse' },
  { from: 'text-[var(--color-text-link)]', to: 'text-text-link' },
  { from: 'text-[var(--color-brand-primary)]', to: 'text-brand-primary' },
  { from: 'text-[var(--color-brand-text)]', to: 'text-brand-text' },

  // Border colors
  { from: 'border-[var(--color-border-primary)]', to: 'border-border-primary' },
  { from: 'border-[var(--color-border-secondary)]', to: 'border-border-secondary' },
  { from: 'border-[var(--color-border-tertiary)]', to: 'border-border-tertiary' },
  { from: 'border-[var(--color-border-input)]', to: 'border-border-input' },
  { from: 'border-[var(--color-border-focus)]', to: 'border-border-focus' },
  { from: 'border-[var(--color-border-error)]', to: 'border-border-error' },
  { from: 'border-[var(--color-border-success)]', to: 'border-border-success' },
  { from: 'border-[var(--color-brand-primary)]', to: 'border-brand-primary' },
  { from: 'border-[var(--color-brand-light)]', to: 'border-brand-light' },

  // Placeholder
  { from: 'placeholder-[var(--color-text-muted)]', to: 'placeholder-text-muted' },

  // Dark variants (these should work with the .dark class on html via CSS variable changes)
  { from: 'dark:bg-[var(--color-bg-primary)]', to: '' },
  { from: 'dark:bg-[var(--color-bg-secondary)]', to: '' },
  { from: 'dark:bg-[var(--color-bg-tertiary)]', to: '' },
  { from: 'dark:bg-[var(--color-bg-hover)]', to: '' },
  { from: 'dark:bg-[var(--color-bg-input)]', to: '' },
  { from: 'dark:bg-[var(--color-brand-light)]', to: '' },
  { from: 'dark:text-[var(--color-text-primary)]', to: '' },
  { from: 'dark:text-[var(--color-text-secondary)]', to: '' },
  { from: 'dark:text-[var(--color-text-tertiary)]', to: '' },
  { from: 'dark:text-[var(--color-text-muted)]', to: '' },
  { from: 'dark:text-[var(--color-brand-primary)]', to: '' },
  { from: 'dark:text-[var(--color-brand-text)]', to: '' },
  { from: 'dark:border-[var(--color-border-primary)]', to: '' },
  { from: 'dark:border-[var(--color-border-secondary)]', to: '' },
  { from: 'dark:border-[var(--color-border-tertiary)]', to: '' },
  { from: 'dark:border-[var(--color-border-input)]', to: '' },
  { from: 'dark:hover:bg-[var(--color-bg-hover)]', to: '' },
  { from: 'dark:hover:text-[var(--color-brand-primary)]', to: '' },

  // Hover variants - keep as-is, they should work with CSS variable changes
  // But we need to add hover: prefix to the utility classes
];

// Files to process
const files = [
  'frontend/src/app/page.tsx',
  'frontend/src/app/laptops/[id]/page.tsx',
  'frontend/src/app/identify/page.tsx',
  'frontend/src/app/components/compare/page.tsx',
  'frontend/src/app/repair-reports/page.tsx',
  'frontend/src/app/workspace/page.tsx',
  'frontend/src/app/workspace/join/page.tsx',
  'frontend/src/app/admin/page.tsx',
  'frontend/src/components/PageHeader.tsx',
  'frontend/src/components/ThemeToggle.tsx',
];

function processFile(filePath) {
  let content = fs.readFileSync(filePath, 'utf8');
  let originalContent = content;
  let changes = 0;

  for (const { from, to } of replacements) {
    const regex = new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
    const matches = content.match(regex);
    if (matches) {
      changes += matches.length;
      if (to === '') {
        content = content.replace(regex, '');
      } else {
        content = content.replace(regex, to);
      }
    }
  }

  // Clean up double spaces in className
  content = content.replace(/className="([^"]*)"/g, (match, classNames) => {
    const cleaned = classNames.replace(/\s+/g, ' ').trim();
    return `className="${cleaned}"`;
  });

  if (content !== originalContent) {
    fs.writeFileSync(filePath, content);
    console.log(`✓ ${filePath}: ${changes} replacements`);
  } else {
    console.log(`- ${filePath}: no changes`);
  }
}

for (const file of files) {
  const fullPath = path.join(__dirname, file);
  if (fs.existsSync(fullPath)) {
    processFile(fullPath);
  } else {
    console.log(`✗ ${file}: not found`);
  }
}

console.log('\nDone! Run npm run build to verify.');