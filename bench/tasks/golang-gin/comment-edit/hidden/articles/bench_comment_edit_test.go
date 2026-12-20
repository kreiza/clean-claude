package articles

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gothinkster/golang-gin-realworld-example-app/common"
	"github.com/stretchr/testify/assert"
)

func benchDo(method, url, body string, userID uint) *httptest.ResponseRecorder {
	r := setupRouter()
	req, _ := http.NewRequest(method, url, bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	if userID != 0 {
		common.HeaderTokenMock(req, userID)
	}
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

func benchCreateComment(t *testing.T, slug string, userID uint) map[string]interface{} {
	w := benchDo("POST", "/api/articles/"+slug+"/comments", `{"comment":{"body":"original"}}`, userID)
	assert.Equal(t, http.StatusCreated, w.Code, w.Body.String())
	var out map[string]map[string]interface{}
	assert.NoError(t, json.Unmarshal(w.Body.Bytes(), &out))
	return out["comment"]
}

func TestBenchCommentEditByAuthor(t *testing.T) {
	article, _ := createArticleWithUser("Edit Me", fmt.Sprintf("edit-me-%d", common.RandInt()))
	author := createTestUser()
	c := benchCreateComment(t, article.Slug, author.ID)
	time.Sleep(10 * time.Millisecond)
	url := fmt.Sprintf("/api/articles/%s/comments/%v", article.Slug, c["id"])
	w := benchDo("PUT", url, `{"comment":{"body":"edited body"}}`, author.ID)
	assert.Equal(t, http.StatusOK, w.Code, w.Body.String())
	var out map[string]map[string]interface{}
	assert.NoError(t, json.Unmarshal(w.Body.Bytes(), &out))
	assert.Equal(t, "edited body", out["comment"]["body"])
	assert.Equal(t, c["id"], out["comment"]["id"])
	assert.NotEqual(t, c["updatedAt"], out["comment"]["updatedAt"])
	assert.NotNil(t, out["comment"]["author"])
	list := benchDo("GET", "/api/articles/"+article.Slug+"/comments", "", 0)
	assert.Contains(t, list.Body.String(), "edited body")
}

func TestBenchCommentEditForbiddenAndUnauthenticated(t *testing.T) {
	article, _ := createArticleWithUser("No Edit", fmt.Sprintf("no-edit-%d", common.RandInt()))
	author := createTestUser()
	other := createTestUser()
	c := benchCreateComment(t, article.Slug, author.ID)
	url := fmt.Sprintf("/api/articles/%s/comments/%v", article.Slug, c["id"])
	assert.Equal(t, http.StatusForbidden, benchDo("PUT", url, `{"comment":{"body":"hijack"}}`, other.ID).Code)
	assert.Equal(t, http.StatusUnauthorized, benchDo("PUT", url, `{"comment":{"body":"anon"}}`, 0).Code)
	list := benchDo("GET", "/api/articles/"+article.Slug+"/comments", "", 0)
	assert.NotContains(t, list.Body.String(), "hijack")
}

func TestBenchCommentEditNotFound(t *testing.T) {
	article, _ := createArticleWithUser("Missing", fmt.Sprintf("missing-%d", common.RandInt()))
	otherArticle, _ := createArticleWithUser("Other", fmt.Sprintf("other-%d", common.RandInt()))
	author := createTestUser()
	c := benchCreateComment(t, article.Slug, author.ID)
	body := `{"comment":{"body":"x"}}`
	assert.Equal(t, http.StatusNotFound, benchDo("PUT", fmt.Sprintf("/api/articles/no-such-article-%d/comments/%v", common.RandInt(), c["id"]), body, author.ID).Code)
	assert.Equal(t, http.StatusNotFound, benchDo("PUT", "/api/articles/"+article.Slug+"/comments/999999", body, author.ID).Code)
	assert.Equal(t, http.StatusNotFound, benchDo("PUT", fmt.Sprintf("/api/articles/%s/comments/%v", otherArticle.Slug, c["id"]), body, author.ID).Code)
}

func TestBenchCommentEditValidation(t *testing.T) {
	article, _ := createArticleWithUser("Validate", fmt.Sprintf("validate-%d", common.RandInt()))
	author := createTestUser()
	c := benchCreateComment(t, article.Slug, author.ID)
	url := fmt.Sprintf("/api/articles/%s/comments/%v", article.Slug, c["id"])
	assert.Equal(t, http.StatusUnprocessableEntity, benchDo("PUT", url, `{"comment":{"body":""}}`, author.ID).Code)
	assert.Equal(t, http.StatusUnprocessableEntity, benchDo("PUT", url, `{"comment":{}}`, author.ID).Code)
}
