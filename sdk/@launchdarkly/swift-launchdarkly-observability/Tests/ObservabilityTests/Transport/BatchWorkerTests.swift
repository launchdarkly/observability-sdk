import Foundation
import Testing
import Common
@testable import LaunchDarklyOtel

struct BatchWorkerTests {
    @Test("A client error the same request would get again is permanent", arguments: [400, 401, 403, 404, 413, 422])
    func permanentRejection(status: Int) {
        #expect(BatchWorker.isPermanentRejection(NetworkError.httpStatus(status, data: nil)))
    }

    @Test("Timeouts, throttling, server errors and transport failures are retried", arguments: [408, 429, 500, 503])
    func retriedStatus(status: Int) {
        #expect(!BatchWorker.isPermanentRejection(NetworkError.httpStatus(status, data: nil)))
    }

    @Test("A failure without a status is retried")
    func retriedTransport() {
        #expect(!BatchWorker.isPermanentRejection(URLError(.notConnectedToInternet)))
        #expect(!BatchWorker.isPermanentRejection(NetworkError.transport(URLError(.timedOut))))
    }
}
