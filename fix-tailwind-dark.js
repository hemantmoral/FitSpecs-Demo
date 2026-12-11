const fs = require('fs');
const path = require('path');

// Mapping from arbitrary values to CSS variables
const replacements = [
  // Backgrounds
  { from: 'bg-[#f7f9fc]', to: 'bg-[var(--color-bg-primary)]' },
  { from: 'dark:bg-[#0b1f3a]', to: '' },
  { from: 'bg-white/95', to: 'bg-[var(--color-bg-secondary)]/95' },
  { from: 'dark:bg-[#112440]/95', to: '' },
  { from: 'bg-white', to: 'bg-[var(--color-bg-secondary)]' },
  { from: 'dark:bg-[#112440]', to: '' },
  { from: 'bg-[#fbfcfe]', to: 'bg-[var(--color-bg-tertiary)]' },
  { from: 'dark:bg-[#0f2038]', to: '' },
  { from: 'bg-[#f0f3f7]', to: 'bg-[var(--color-bg-hover)]' },
  { from: 'dark:hover:bg-[#1a3254]', to: '' },
  { from: 'hover:bg-[#f7f9fc]', to: 'hover:bg-[var(--color-bg-hover)]' },
  { from: 'bg-[#f7fbff]', to: 'bg-[var(--color-bg-focus)]' },
  { from: 'bg-[#edf4fc]', to: 'bg-[var(--color-brand-light)]' },
  { from: 'dark:bg-[#142a4a]', to: '' },
  { from: 'bg-[#dce8f7]', to: 'bg-[var(--color-brand-light)]' },
  { from: 'dark:bg-[#1a3254]', to: '' },
  { from: 'bg-[#f8faff]', to: 'bg-[var(--color-bg-focus)]' },
  { from: 'bg-[#f4f7fb]', to: 'bg-[var(--color-bg-tertiary)]' },
  { from: 'bg-[#e3e8ef]', to: 'bg-[var(--color-border-secondary)]' },
  { from: 'bg-[#dde5ef]', to: 'bg-[var(--color-border-tertiary)]' },
  { from: 'dark:border-[#2a4a6e]', to: '' },

  // Text colors
  { from: 'text-[#0b1f3a]', to: 'text-[var(--color-text-primary)]' },
  { from: 'dark:text-[#f0f4fa]', to: '' },
  { from: 'text-[#66758b]', to: 'text-[var(--color-text-secondary)]' },
  { from: 'dark:text-[#a8b4c7]', to: '' },
  { from: 'text-[#53627a]', to: 'text-[var(--color-text-secondary)]' },
  { from: 'text-[#8792a4]', to: 'text-[var(--color-text-muted)]' },
  { from: 'dark:text-[#728096]', to: '' },
  { from: 'text-[#1769d2]', to: 'text-[var(--color-brand-primary)]' },
  { from: 'dark:text-[#5aa0f7]', to: '' },
  { from: 'text-[#7b8798]', to: 'text-[var(--color-text-tertiary)]' },
  { from: 'dark:text-[#8d9ab5]', to: '' },
  { from: 'text-[#a1abba]', to: 'text-[var(--color-text-muted)]' },
  { from: 'dark:text-[#728096]', to: '' },
  { from: 'text-[#69778b]', to: 'text-[var(--color-text-secondary)]' },
  { from: 'dark:text-[#a8b4c7]', to: '' },
  { from: 'text-[#748196]', to: 'text-[var(--color-text-tertiary)]' },
  { from: 'dark:text-[#8d9ab5]', to: '' },
  { from: 'text-[#98a2b1]', to: 'text-[var(--color-text-muted)]' },
  { from: 'dark:text-[#728096]', to: '' },
  { from: 'text-[#728096]', to: 'text-[var(--color-text-tertiary)]' },
  { from: 'dark:text-[#8d9ab5]', to: '' },
  { from: 'text-[#8d9ab5]', to: 'text-[var(--color-text-tertiary)]' },
  { from: 'dark:text-[#8d9ab5]', to: '' },

  // Border colors
  { from: 'border-[#e8edf4]', to: 'border-[var(--color-border-primary)]' },
  { from: 'dark:border-[#1e3a5c]', to: '' },
  { from: 'border-[#edf1f5]', to: 'border-[var(--color-border-secondary)]' },
  { from: 'border-[#edf1f6]', to: 'border-[var(--color-border-secondary)]' },
  { from: 'dark:border-[#1e3a5c]', to: '' },
  { from: 'border-[#dfe6ef]', to: 'border-[var(--color-border-input)]' },
  { from: 'border-[#e5eaf1]', to: 'border-[var(--color-border-tertiary)]' },
  { from: 'dark:border-[#1a3254]', to: '' },
  { from: 'border-[#dde5ef]', to: 'border-[var(--color-border-tertiary)]' },
  { from: 'dark:border-[#2a4a6e]', to: '' },
  { from: 'border-[#dce8f7]', to: 'border-[var(--color-brand-light)]' },
  { from: 'dark:border-[#2a4a6e]', to: '' },
  { from: 'border-[#e3e8ef]', to: 'border-[var(--color-border-secondary)]' },

  // Shadows (using bg variables as approximation)
  { from: 'shadow-[0_18px_50px_rgba(25,55,95,0.10)]', to: 'shadow-[0_18px_50px_var(--color-shadow-lg)]' },
  { from: 'dark:shadow-[0_18px_50px_rgba(0,0,0,0.30)]', to: '' },
  { from: 'shadow-[0_5px_18px_rgba(20,45,80,0.03)]', to: 'shadow-[0_5px_18px_var(--color-shadow-sm)]' },
  { from: 'dark:shadow-[0_5px_18px_rgba(0,0,0,0.20)]', to: '' },
  { from: 'shadow-[0_12px_30px_rgba(20,45,80,0.07)]', to: 'shadow-[0_12px_30px_var(--color-shadow-md)]' },
  { from: 'dark:hover:shadow-[0_12px_30px_rgba(0,0,0,0.30)]', to: '' },
  { from: 'shadow-[0_20px_60px_rgba(20,45,80,0.08)]', to: 'shadow-[0_20px_60px_var(--color-shadow-md)]' },
  { from: 'dark:shadow-[0_20px_60px_rgba(0,0,0,0.30)]', to: '' },

  // Specific hover borders
  { from: 'hover:border-[#bdd4f3]', to: 'hover:border-[var(--color-brand-primary)]' },
  { from: 'dark:hover:border-[#2a4a6e]', to: '' },
  { from: 'hover:border-[#bdd4f3]', to: 'hover:border-[var(--color-brand-primary)]' },
  { from: 'group-hover:text-[#1769d2]', to: 'group-hover:text-[var(--color-brand-primary)]' },
  { from: 'dark:group-hover:text-[#5aa0f7]', to: '' },

  // Placeholder
  { from: 'placeholder-[#8792a4]', to: 'placeholder-[var(--color-text-muted)]' },
  { from: 'dark:placeholder-[#728096]', to: '' },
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

  // Clean up double spaces and empty classNames
  content = content.replace(/\s+/g, ' ');
  content = content.replace(/className=""/g, '');
  content = content.replace(/className=" "/g, '');
  content = content.replace(/className="  "/g, 'className=""');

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