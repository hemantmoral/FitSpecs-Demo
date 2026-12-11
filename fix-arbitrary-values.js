const fs = require('fs');
const path = require('path');

// Mapping from semantic classes to arbitrary values
const replacements = [
  // Backgrounds
  { from: 'bg-bg-primary', to: 'bg-[var(--color-bg-primary)]' },
  { from: 'bg-bg-secondary', to: 'bg-[var(--color-bg-secondary)]' },
  { from: 'bg-bg-tertiary', to: 'bg-[var(--color-bg-tertiary)]' },
  { from: 'bg-bg-hover', to: 'bg-[var(--color-bg-hover)]' },
  { from: 'bg-bg-input', to: 'bg-[var(--color-bg-input)]' },
  { from: 'bg-bg-code', to: 'bg-[var(--color-bg-code)]' },
  { from: 'bg-bg-badge', to: 'bg-[var(--color-bg-badge)]' },
  { from: 'bg-bg-badge-dark', to: 'bg-[var(--color-bg-badge-dark)]' },
  { from: 'bg-bg-card-hover', to: 'bg-[var(--color-bg-card-hover)]' },
  { from: 'bg-bg-focus', to: 'bg-[var(--color-bg-focus)]' },
  { from: 'bg-brand-primary', to: 'bg-[var(--color-brand-primary)]' },
  { from: 'bg-brand-primary-hover', to: 'bg-[var(--color-brand-primary-hover)]' },
  { from: 'bg-brand-light', to: 'bg-[var(--color-brand-light)]' },
  { from: 'bg-brand-text', to: 'bg-[var(--color-brand-text)]' },
  { from: 'bg-border-secondary', to: 'bg-[var(--color-border-secondary)]' },
  { from: 'bg-border-tertiary', to: 'bg-[var(--color-border-tertiary)]' },

  // Text colors
  { from: 'text-text-primary', to: 'text-[var(--color-text-primary)]' },
  { from: 'text-text-secondary', to: 'text-[var(--color-text-secondary)]' },
  { from: 'text-text-tertiary', to: 'text-[var(--color-text-tertiary)]' },
  { from: 'text-text-muted', to: 'text-[var(--color-text-muted)]' },
  { from: 'text-text-inverse', to: 'text-[var(--color-text-inverse)]' },
  { from: 'text-text-link', to: 'text-[var(--color-text-link)]' },
  { from: 'text-brand-primary', to: 'text-[var(--color-brand-primary)]' },
  { from: 'text-brand-text', to: 'text-[var(--color-brand-text)]' },

  // Border colors
  { from: 'border-border-primary', to: 'border-[var(--color-border-primary)]' },
  { from: 'border-border-secondary', to: 'border-[var(--color-border-secondary)]' },
  { from: 'border-border-tertiary', to: 'border-[var(--color-border-tertiary)]' },
  { from: 'border-border-input', to: 'border-[var(--color-border-input)]' },
  { from: 'border-border-focus', to: 'border-[var(--color-border-focus)]' },
  { from: 'border-border-error', to: 'border-[var(--color-border-error)]' },
  { from: 'border-border-success', to: 'border-[var(--color-border-success)]' },
  { from: 'border-brand-primary', to: 'border-[var(--color-brand-primary)]' },
  { from: 'border-brand-light', to: 'border-[var(--color-brand-light)]' },

  // Placeholder
  { from: 'placeholder-text-muted', to: 'placeholder-[var(--color-text-muted)]' },

  // Clean up any remaining dark: classes - convert to arbitrary values with dark:
  { from: 'dark:bg-bg-primary', to: 'dark:bg-[var(--color-bg-primary)]' },
  { from: 'dark:bg-bg-secondary', to: 'dark:bg-[var(--color-bg-secondary)]' },
  { from: 'dark:bg-bg-tertiary', to: 'dark:bg-[var(--color-bg-tertiary)]' },
  { from: 'dark:bg-bg-hover', to: 'dark:bg-[var(--color-bg-hover)]' },
  { from: 'dark:bg-bg-input', to: 'dark:bg-[var(--color-bg-input)]' },
  { from: 'dark:bg-brand-light', to: 'dark:bg-[var(--color-brand-light)]' },
  { from: 'dark:text-text-primary', to: 'dark:text-[var(--color-text-primary)]' },
  { from: 'dark:text-text-secondary', to: 'dark:text-[var(--color-text-secondary)]' },
  { from: 'dark:text-text-tertiary', to: 'dark:text-[var(--color-text-tertiary)]' },
  { from: 'dark:text-text-muted', to: 'dark:text-[var(--color-text-muted)]' },
  { from: 'dark:text-brand-primary', to: 'dark:text-[var(--color-brand-primary)]' },
  { from: 'dark:text-brand-text', to: 'dark:text-[var(--color-brand-text)]' },
  { from: 'dark:border-border-primary', to: 'dark:border-[var(--color-border-primary)]' },
  { from: 'dark:border-border-secondary', to: 'dark:border-[var(--color-border-secondary)]' },
  { from: 'dark:border-border-tertiary', to: 'dark:border-[var(--color-border-tertiary)]' },
  { from: 'dark:border-border-input', to: 'dark:border-[var(--color-border-input)]' },
  { from: 'dark:hover:bg-bg-hover', to: 'dark:hover:bg-[var(--color-bg-hover)]' },
  { from: 'dark:hover:text-brand-primary', to: 'dark:hover:text-[var(--color-brand-primary)]' },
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
      content = content.replace(regex, to);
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