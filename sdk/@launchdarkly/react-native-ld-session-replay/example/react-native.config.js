const path = require('path');

module.exports = {
  project: {
    ios: {
      automaticPodsInstallation: true,
    },
  },
  dependencies: {
    // The native module ships in @launchdarkly/observability-react-native; the session replay
    // package is JavaScript only.
    '@launchdarkly/observability-react-native': {
      root: path.join(__dirname, '../../observability-react-native'),
      platforms: {
        // Codegen script incorrectly fails without this
        // So we explicitly specify the platforms with empty object
        ios: {},
        android: {},
      },
    },
  },
};
