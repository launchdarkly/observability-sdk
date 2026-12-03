package hlog

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestFormatAttributes_JSONStringExpansionAllowlist(t *testing.T) {
	got := FormatAttributes("url.query_params", `{"foo":"bar","baz":"qux"}`)
	assert.Equal(t, map[string]string{
		"url.query_params.foo": "bar",
		"url.query_params.baz": "qux",
	}, got)
}

func TestFormatAttributes_JSONStringNotInAllowlist(t *testing.T) {
	raw := `{"foo":"bar"}`
	got := FormatAttributes("http.request.body", raw)
	assert.Equal(t, map[string]string{"http.request.body": raw}, got)
}

func TestFormatAttributes_NonJSONAllowlistedKey(t *testing.T) {
	got := FormatAttributes("url.query_params", "not-json")
	assert.Equal(t, map[string]string{"url.query_params": "not-json"}, got)
}

func TestFormatAttributes_InvalidJSONAllowlistedKey(t *testing.T) {
	raw := `{"foo":`
	got := FormatAttributes("url.query_params", raw)
	assert.Equal(t, map[string]string{"url.query_params": raw}, got)
}

func TestFormatAttributes_LeadingWhitespaceJSON(t *testing.T) {
	got := FormatAttributes("url.query_params", `   {"foo":"bar"}`)
	assert.Equal(t, map[string]string{"url.query_params.foo": "bar"}, got)
}

func TestFormatAttributes_NestedJSONObjectInAllowlist(t *testing.T) {
	got := FormatAttributes("url.query_params", `{"filter":{"id":"1"}}`)
	assert.Equal(t, map[string]string{"url.query_params.filter.id": "1"}, got)
}

func TestFormatAttributes_PassesThroughForOtherTypes(t *testing.T) {
	got := FormatAttributes("count", int64(7))
	assert.Equal(t, map[string]string{"count": "7"}, got)

	got = FormatAttributes("ratio", 1.5)
	assert.Equal(t, map[string]string{"ratio": "1.5"}, got)

	got = FormatAttributes("ok", true)
	assert.Equal(t, map[string]string{"ok": "true"}, got)
}

func TestFormatAttributes_NestedMapStillFlattens(t *testing.T) {
	got := FormatAttributes("a", map[string]interface{}{
		"b": map[string]interface{}{"c": "d"},
	})
	assert.Equal(t, map[string]string{"a.b.c": "d"}, got)
}

func TestFormatAttributes_SliceAndKeyNormalization(t *testing.T) {
	got := FormatAttributes("a b", []interface{}{"x", map[string]interface{}{"c d": int64(1)}})
	assert.Equal(t, map[string]string{"a_b.0": "x", "a_b.1.c_d": "1"}, got)

	got = FormatAttributes("cs(Referrer)", "r")
	assert.Equal(t, map[string]string{"cs.Referrer": "r"}, got)

	got = FormatAttributes("a", map[string]interface{}{"cs(Referrer)": "r"})
	assert.Equal(t, map[string]string{"a.cs.Referrer": "r"}, got)
}

func TestFormatAttributes_EmptyAndUnsupportedValues(t *testing.T) {
	assert.Empty(t, FormatAttributes("a", []interface{}{}))
	assert.Empty(t, FormatAttributes("a", map[string]interface{}{}))
	assert.Empty(t, FormatAttributes("a", nil))
}

func TestFormatAttributes_TruncatesLongStrings(t *testing.T) {
	got := FormatAttributes("a", strings.Repeat("x", LogAttributeValueLengthLimit+10))
	assert.Equal(t, LogAttributeValueLengthLimit+3, len(got["a"]))
	assert.True(t, strings.HasSuffix(got["a"], "..."))
}

func TestFormatAttributesInto_MergesIntoDestination(t *testing.T) {
	dst := map[string]string{"keep": "me"}
	FormatAttributesInto(dst, "a", map[string]interface{}{"b": "c"})
	assert.Equal(t, map[string]string{"keep": "me", "a.b": "c"}, dst)
}

var benchAttrs = map[string]interface{}{
	"http.method": "GET", "http.status_code": int64(200), "ok": true, "ratio": 1.5, "service.name": "svc",
}

func BenchmarkFormatAttributesInto_Scalars(b *testing.B) {
	dst := make(map[string]string, len(benchAttrs))
	b.ReportAllocs()
	for i := 0; i < b.N; i++ {
		for k, v := range benchAttrs {
			FormatAttributesInto(dst, k, v)
		}
	}
}

func TestFormatAttributes_JSONExpansionNestedUnderPrefix(t *testing.T) {
	got := FormatAttributes("outer", map[string]interface{}{"url.query_params": `{"a":"1"}`})
	assert.Equal(t, map[string]string{"outer.url.query_params.a": "1"}, got)

	got = FormatAttributes("outer", []interface{}{map[string]interface{}{"url.query_params": `{"a":"1"}`}})
	assert.Equal(t, map[string]string{"outer.0.url.query_params.a": "1"}, got)
}

func TestFormatAttributes_EmptyJSONExpansionFallsBackToRawString(t *testing.T) {
	got := FormatAttributes("outer", map[string]interface{}{"url.query_params": `{}`})
	assert.Equal(t, map[string]string{"outer.url.query_params": "{}"}, got)
}
