// TAIO Time App — Swift Sources Integrity Checker (PRD v0.3.60 Part B)
// Ensures every .swift file in ios/App/App is registered in project.pbxproj Sources
// to prevent orphaned native code from slipping through silently.

const fs = require('fs');
const path = require('path');

const PBXPROJ_PATH = path.resolve(__dirname, '../ios/App/App.xcodeproj/project.pbxproj');
const SWIFT_ROOT = path.resolve(__dirname, '../ios/App/App');

// Explicit exclusions list with documented reasons (PRD v0.3.60 Part B2)
const EXCLUSIONS = {
  'TAIOScreenTimePlugin.swift': 'Requires FamilyControls entitlement from Apple which requires paid developer program review (PRD v0.3.53/v0.3.60)'
};

if (!fs.existsSync(PBXPROJ_PATH)) {
  console.error(`[check-swift-sources] ERROR: File not found: ${PBXPROJ_PATH}`);
  process.exit(1);
}

const pbxproj = fs.readFileSync(PBXPROJ_PATH, 'utf8');

function getSwiftFiles(dir) {
  let results = [];
  const list = fs.readdirSync(dir);
  list.forEach(file => {
    const fullPath = path.join(dir, file);
    const stat = fs.statSync(fullPath);
    if (stat && stat.isDirectory()) {
      results = results.concat(getSwiftFiles(fullPath));
    } else if (file.endsWith('.swift')) {
      results.push(fullPath);
    }
  });
  return results;
}

const files = getSwiftFiles(SWIFT_ROOT);
let errors = 0;

console.log(`[check-swift-sources] Checking ${files.length} Swift files against project.pbxproj...`);

files.forEach(file => {
  const base = path.basename(file);
  const inSources = pbxproj.includes(`${base} in Sources`);
  
  if (inSources) {
    // OK
  } else if (EXCLUSIONS[base]) {
    console.log(`  [EXCLUDED] ${base} — Reason: ${EXCLUSIONS[base]}`);
  } else {
    console.error(`  [MISSING] ${path.relative(process.cwd(), file)} is NOT registered in project.pbxproj Sources!`);
    errors++;
  }
});

if (errors > 0) {
  console.error(`\n[check-swift-sources] FAILED: Found ${errors} unregistered Swift file(s).`);
  process.exit(1);
}

console.log(`[check-swift-sources] PASSED: All ${files.length - Object.keys(EXCLUSIONS).length} active Swift files are properly registered in project.pbxproj Sources.\n`);
