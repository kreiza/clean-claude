package articles

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gothinkster/golang-gin-realworld-example-app/common"
	"github.com/stretchr/testify/assert"
)

func benchGet(url string, userID uint) *httptest.ResponseRecorder {
	r := setupRouter()
	req, _ := http.NewRequest("GET", url, bytes.NewBufferString(""))
	if userID != 0 {
		common.HeaderTokenMock(req, userID)
	}
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

func TestBenchInvalidPaginationIs422(t *testing.T) {
	user := createTestUser()
	for _, base := range []string{"/api/articles", "/api/articles/feed"} {
		for _, q := range []string{"limit=abc", "limit=0", "limit=-5", "limit=101", "limit=100000", "offset=-1", "offset=abc"} {
			w := benchGet(base+"?"+q, user.ID)
			assert.Equal(t, http.StatusUnprocessableEntity, w.Code, base+"?"+q+": "+w.Body.String())
			param := "limit"
			if q[:6] == "offset" {
				param = "offset"
			}
			assert.Contains(t, w.Body.String(), param, base+"?"+q)
		}
	}
}

func TestBenchValidPaginationStillWorks(t *testing.T) {
	user := createTestUser()
	for i := 0; i < 3; i++ {
		createArticleWithUser("Page", "page-"+common.RandString(10))
	}
	for _, base := range []string{"/api/articles", "/api/articles/feed"} {
		for _, q := range []string{"", "limit=1", "limit=100", "offset=0", "limit=2&offset=1"} {
			w := benchGet(base+"?"+q, user.ID)
			assert.Equal(t, http.StatusOK, w.Code, base+"?"+q+": "+w.Body.String())
		}
	}
	w := benchGet("/api/articles?limit=1", user.ID)
	var out struct {
		Articles []map[string]interface{} `json:"articles"`
	}
	assert.NoError(t, json.Unmarshal(w.Body.Bytes(), &out))
	assert.Len(t, out.Articles, 1)
}
