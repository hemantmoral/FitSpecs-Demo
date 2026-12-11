const fs = require('fs');
const path = require('path');

// Mapping from CSS variable syntax to semantic Tailwind classes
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
  { from: 'bg-[var(--color-brand-light)]', to: 'bg-brand-light' },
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
  { from: 'border-[var(--color-brand-light)]', to: 'border-brand-light' },

  // Shadows (keep as arbitrary values since they're complex)
  { from: 'shadow-[0_18px_50px_var(--color-shadow-lg)]', to: 'shadow-[0_18px_50px_rgba(25,55,95,0.10)] dark:shadow-[0_18px_50px_rgba(0,0,0,0.30)]' },
  { from: 'shadow-[0_5px_18px_var(--color-shadow-sm)]', to: 'shadow-[0_5px_18px_rgba(20,45,80,0.03)] dark:shadow-[0_5px_18px_rgba(0,0,0,0.20)]' },
  { from: 'shadow-[0_12px_30px_var(--color-shadow-md)]', to: 'shadow-[0_12px_30px_rgba(20,45,80,0.07)] dark:shadow-[0_12px_30px_rgba(0,0,0,0.30)]' },
  { from: 'shadow-[0_20px_60px_var(--color-shadow-md)]', to: 'shadow-[0_20px_60px_rgba(20,45,80,0.08)] dark:shadow-[0_20px_60px_rgba(0,0,0,0.30)]' },

  // Placeholder
  { from: 'placeholder-[var(--color-text-muted)]', to: 'placeholder-text-muted' },

  // Clean up any remaining dark: classes that were missed
  { from: 'dark:border-[#3a5a7e]', to: 'dark:border-border-input' },
  { from: 'dark:bg-[#1a3254]', to: 'dark:bg-bg-hover' },
  { from: 'dark:text-[#e8edf4]', to: 'dark:text-text-primary' },
  { from: 'dark:hover:bg-[#224066]', to: 'dark:hover:bg-bg-hover' },
  { from: 'dark:border-[#2a4a6e]', to: 'dark:border-border-input' },
  { from: 'dark:bg-[#112440]', to: 'dark:bg-bg-secondary' },
  { from: 'dark:text-[#a8b4c7]', to: 'dark:text-text-secondary' },
  { from: 'dark:hover:bg-[#1a3254]', to: 'dark:hover:bg-bg-hover' },
  { from: 'dark:border-[#1e3a5c]', to: 'dark:border-border-secondary' },
  { from: 'dark:text-[#f0f4fa]', to: 'dark:text-text-primary' },
  { from: 'dark:text-[#5aa0f7]', to: 'dark:text-brand-primary' },
  { from: 'dark:bg-[#142a4a]', to: 'dark:bg-brand-light' },
  { from: 'dark:text-[#8d9ab5]', to: 'dark:text-text-tertiary' },
  { from: 'dark:text-[#728096]', to: 'dark:text-text-muted' },
  { from: 'dark:bg-[#0f2038]', to: 'dark:bg-bg-tertiary' },
  { from: 'dark:border-[#1a3254]', to: 'dark:border-border-tertiary' },
  { from: 'dark:bg-[#0b1f3a]', to: 'dark:bg-bg-primary' },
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