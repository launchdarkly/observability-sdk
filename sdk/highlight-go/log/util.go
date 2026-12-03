package hlog

import (
	"context"
	"encoding/json"
	"regexp"
	"strconv"
	"strings"
	"time"

	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	semconv "go.opentelemetry.io/otel/semconv/v1.25.0"
	"go.opentelemetry.io/otel/trace"

	"github.com/highlight/highlight/sdk/highlight-go"
)

const TimestampFormat = "2006-01-02T15:04:05.000Z"
const TimestampFormatNano = "2006-01-02T15:04:05.999999999Z"
const LogAttributeValueLengthLimit = 2 << 15
const MaxLogAttributesDepth uint8 = 255

type PinoLog struct {
	Level    uint8  `json:"level"`
	Time     int64  `json:"time"`
	PID      int64  `json:"pid"`
	Hostname string `json:"hostname"`
	Message  string `json:"msg"`
}

type PinoLogs struct {
	Logs []*PinoLog `json:"logs"`
}

type Log struct {
	Message    any    `json:"message"`
	Timestamp  string `json:"timestamp"`
	Level      string `json:"level"`
	Attributes map[string]string
}

func (l *Log) GetMessage() string {
	if m, ok := l.Message.(string); ok {
		return m
	}
	val, _ := json.Marshal(l.Message)
	return string(val)
}

func (l *Log) GetMessageMap() map[string]string {
	result := make(map[string]string)
	if m, ok := l.Message.(map[string]interface{}); ok {
		for k, v := range m {
			FormatAttributesInto(result, k, v)
		}
	}
	return result
}

type VercelProxy struct {
	Timestamp   int64    `json:"timestamp"`
	Method      string   `json:"method"`
	Scheme      string   `json:"scheme"`
	Host        string   `json:"host"`
	Path        string   `json:"path"`
	UserAgent   []string `json:"userAgent"`
	Referer     string   `json:"referer"`
	StatusCode  int64    `json:"statusCode"`
	ClientIp    string   `json:"clientIp"`
	Region      string   `json:"region"`
	CacheId     string   `json:"cacheId"`
	VercelCache string   `json:"vercelCache"`
}

type VercelLog struct {
	Id           string `json:"id"`
	Message      string `json:"message"`
	Timestamp    int64  `json:"timestamp"`
	Source       string `json:"source"`
	ProjectId    string `json:"projectId"`
	DeploymentId string `json:"deploymentId"`
	BuildId      string `json:"buildId"`
	Host         string `json:"host"`

	Type       string `json:"type"`
	Level      string `json:"level"`
	Entrypoint string `json:"entrypoint"`

	RequestId   string      `json:"requestId"`
	StatusCode  int64       `json:"statusCode"`
	Destination string      `json:"destination"`
	Path        string      `json:"path"`
	Proxy       VercelProxy `json:"proxy"`
}

var reservedVercelLogAttributes = map[string]bool{
	"vercel.timestamp": true, "vercel.proxy.timestamp": true, "vercel.message": true,
}

func submitVercelLog(ctx context.Context, tracer trace.Tracer, projectID int, serviceName string, log VercelLog) {
	ctx = context.WithValue(ctx, highlight.ContextKeys.SessionSecureID, log.RequestId)
	ctx = context.WithValue(ctx, highlight.ContextKeys.RequestID, log.RequestId)

	t := time.UnixMilli(log.Timestamp)
	span, _ := highlight.StartTraceWithTracer(
		ctx, tracer, highlight.LogSpanName, t,
		[]trace.SpanStartOption{trace.WithSpanKind(trace.SpanKindProducer)},
		attribute.String(highlight.ProjectIDAttribute, strconv.Itoa(projectID)),
		semconv.ServiceNameKey.String(serviceName),
	)
	defer highlight.EndTrace(span)

	var level string
	if log.Type == "stdout" {
		level = "INFO"
	} else if log.Type == "stderr" {
		level = "ERROR"
	} else if log.Level == "warning" {
		level = "WARN"
	} else {
		level = strings.ToUpper(log.Level)
	}

	attrs := []attribute.KeyValue{
		LogSeverityKey.String(level),
		LogMessageKey.String(log.Message),
		semconv.ServiceVersionKey.String(log.DeploymentId),
		semconv.CodeNamespaceKey.String(log.Source),
		semconv.CodeFilepathKey.String(log.Path),
		semconv.CodeFunctionKey.String(log.Entrypoint),
		semconv.HostNameKey.String(log.Host),
	}

	if log.Proxy.Method != "" {
		attrs = append(attrs, semconv.HTTPMethodKey.String(log.Proxy.Method))
	}

	if log.StatusCode != 0 {
		attrs = append(attrs, semconv.HTTPStatusCodeKey.Int64(log.StatusCode))
	}

	if len(log.Proxy.UserAgent) > 0 {
		attrs = append(attrs, semconv.HTTPUserAgentKey.String(strings.Join(log.Proxy.UserAgent, ",")))
	}

	if bytes, err := json.Marshal(&log); err == nil {
		logMap := map[string]interface{}{}
		if err := json.Unmarshal(bytes, &logMap); err == nil {
			for k, v := range FormatAttributes("vercel", logMap) {
				if !reservedVercelLogAttributes[k] && v != "" {
					attrs = append(attrs, attribute.String(k, v))
				}
			}
		}
	}

	span.AddEvent(highlight.LogEvent, trace.WithAttributes(attrs...), trace.WithTimestamp(t))
	if log.Type == "error" {
		span.SetStatus(codes.Error, log.Message)
	}
}

func SubmitVercelLogs(ctx context.Context, tracer trace.Tracer, projectID int, serviceName string, logs []VercelLog) {
	if len(logs) == 0 {
		return
	}

	for _, log := range logs {
		submitVercelLog(ctx, tracer, projectID, serviceName, log)
	}
}

func SubmitHTTPLog(ctx context.Context, tracer trace.Tracer, projectID int, lg Log) error {
	attrs := []attribute.KeyValue{
		LogSeverityKey.String(lg.Level),
		LogMessageKey.String(lg.GetMessage()),
	}
	for k, v := range lg.Attributes {
		attrs = append(attrs, attribute.String(k, v))
	}
	if m := lg.GetMessageMap(); m != nil {
		for k, v := range m {
			attrs = append(attrs, attribute.String(k, v))
		}
	}

	var sessionID, requestID string
	for _, opt := range []struct {
		key string
		val *string
	}{
		{highlight.SessionIDAttribute, &sessionID},
		{highlight.DeprecatedSessionIDAttribute, &sessionID},
		{"secure_session_id", &sessionID},
		{highlight.RequestIDAttribute, &requestID},
		{highlight.DeprecatedRequestIDAttribute, &requestID},
		{"trace_id", &requestID},
		{"traceId", &requestID},
		{"traceID", &requestID},
	} {
		if *opt.val != "" {
			continue
		}
		if val, ok := lg.Attributes[opt.key]; ok && val != "" {
			*opt.val = val
		}
	}
	ctx = context.WithValue(ctx, highlight.ContextKeys.SessionSecureID, sessionID)
	ctx = context.WithValue(ctx, highlight.ContextKeys.RequestID, requestID)

	var t time.Time
	var err error
	t, err = time.Parse(TimestampFormat, lg.Timestamp)
	if err != nil {
		t, err = time.Parse(TimestampFormatNano, lg.Timestamp)
		if err != nil {
			return err
		}
	}

	span, _ := highlight.StartTraceWithTracer(
		ctx, tracer, highlight.LogSpanName, t,
		[]trace.SpanStartOption{trace.WithSpanKind(trace.SpanKindProducer)},
		attribute.String(highlight.ProjectIDAttribute, strconv.Itoa(projectID)),
	)
	defer highlight.EndTrace(span)
	span.AddEvent(highlight.LogEvent, trace.WithAttributes(attrs...), trace.WithTimestamp(t))
	if lg.Level == "error" {
		span.SetStatus(codes.Error, lg.GetMessage())
	}
	return nil
}

// parenKeySyntax matches a parenthesis pattern, i.e. `cs(Referrer)`
var parenKeySyntax = regexp.MustCompile(`(.+)\((.+)\)`)

// jsonExpansionAllowlist names attribute keys whose string values are expected
// to be JSON-encoded objects/arrays and should be parsed and flattened, so the
// resulting map keys (e.g. `url.query_params.foo`) round-trip through
// flat.Unflatten on the read side. Keep this list small — every distinct
// child key becomes a permanent entry in the ClickHouse
// Map(LowCardinality(String), String) dictionary.
var jsonExpansionAllowlist = map[string]bool{
	"url.query_params": true,
}

// formatAttributes writes the flattened v into dst under prefix+k. Only k is
// normalized, so each nesting level is normalized independently of its prefix.
func formatAttributes(dst map[string]string, prefix, k string, v interface{}, depth uint8) {
	if depth >= MaxLogAttributesDepth {
		return
	}
	if strings.Contains(k, "(") {
		k = parenKeySyntax.ReplaceAllString(k, "$1.$2")
	}
	k = strings.ReplaceAll(k, " ", "_")
	switch val := v.(type) {
	case string:
		if len(val) <= LogAttributeValueLengthLimit && jsonExpansionAllowlist[k] && looksLikeJSONObjectOrArray(val) {
			var parsed interface{}
			if err := json.Unmarshal([]byte(val), &parsed); err == nil {
				expanded := make(map[string]string)
				formatAttributes(expanded, prefix, k, parsed, depth+1)
				if len(expanded) > 0 {
					for ek, ev := range expanded {
						dst[ek] = ev
					}
					return
				}
			}
		}
		if len(val) > LogAttributeValueLengthLimit {
			val = val[:LogAttributeValueLengthLimit] + "..."
		}
		dst[prefix+k] = val
	case int64:
		dst[prefix+k] = strconv.FormatInt(val, 10)
	case bool:
		dst[prefix+k] = strconv.FormatBool(val)
	case float64:
		dst[prefix+k] = strconv.FormatFloat(val, 'f', -1, 64)
	case []interface{}:
		for idx, sliceV := range val {
			formatAttributes(dst, prefix, k+"."+strconv.Itoa(idx), sliceV, depth+1)
		}
	case map[string]interface{}:
		childPrefix := prefix + k + "."
		for mapKey, mapV := range val {
			formatAttributes(dst, childPrefix, mapKey, mapV, depth+1)
		}
	}
}

// FormatAttributes flattens v into dot-separated string attributes under k.
func FormatAttributes(k string, v interface{}) map[string]string {
	m := make(map[string]string)
	formatAttributes(m, "", k, v, 0)
	if len(m) == 0 {
		return nil
	}
	return m
}

// FormatAttributesInto is FormatAttributes writing into a non-nil dst.
func FormatAttributesInto(dst map[string]string, k string, v interface{}) {
	formatAttributes(dst, "", k, v, 0)
}

func looksLikeJSONObjectOrArray(s string) bool {
	for i := 0; i < len(s); i++ {
		switch s[i] {
		case ' ', '\t', '\n', '\r':
			continue
		case '{', '[':
			return true
		default:
			return false
		}
	}
	return false
}
