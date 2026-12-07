// Jenkins: verify, build the static site, then deploy (main branch only).
// Needs Node 22+ and rsync/ssh on the agent, and an SSH credential "rustack-deploy".
pipeline {
  agent any
  options { timestamps(); disableConcurrentBuilds() }
  environment {
    NEXT_TELEMETRY_DISABLED = '1'
    DEPLOY_HOST = 'deploy@docs-1'            // change me
    DEPLOY_PATH = '/var/www/rustack-docs'
    // NEXT_PUBLIC_SITE_URL is deliberately not set here (assigning it would override the agent/global value).
    // Set it to https://your-domain via the agent or global environment (or a credentials binding) to make the
    // build indexable. Without it the build is non-indexable (noindex, robots Disallow) and verify:seo expects that.
  }
  stages {
    stage('Install')  { steps { sh 'npm ci --no-audit --no-fund' } }
    stage('Lint & typecheck') { steps { sh 'npm run lint && npm run typecheck' } }
    stage('Verify generators') {
      steps { sh 'npm run verify:playground && npm run verify:schema-designer' }
    }
    stage('Verify Rust samples') {
      when { expression { sh(script: 'command -v cargo', returnStatus: true) == 0 } }
      steps { dir('examples/blog-api') { sh 'cargo build --locked --all-targets --examples' } }
    }
    stage('Verify recipes') {
      // Integration tests need Docker services, so they run in GitHub CI only.
      when { expression { sh(script: 'command -v cargo', returnStatus: true) == 0 } }
      steps {
        dir('examples/recipes') {
          sh 'cargo fmt --all --check && cargo clippy --workspace --all-targets --all-features --locked -- -D warnings && cargo build --workspace --all-targets --locked'
        }
      }
    }
    stage('Build site') {
      steps {
        sh 'npm run build && npm run verify:seo'
        archiveArtifacts artifacts: 'out/**', fingerprint: false
      }
    }
    stage('Deploy') {
      when { branch 'main' }
      steps {
        sshagent(credentials: ['rustack-deploy']) {
          sh 'SKIP_BUILD=1 ./deploy/deploy.sh'
        }
      }
    }
  }
}
