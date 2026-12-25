package comment

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"

	"github.com/google/uuid"

	"marko/internal/features/document"
	"marko/internal/platform/httpx"
)

type Controller struct{ svc *Service }

func NewController(svc *Service) *Controller { return &Controller{svc} }

func (c *Controller) Register(mux *http.ServeMux, auth httpx.Middleware) {
	h := func(f httpx.HandlerFunc) http.Handler { return auth(f) }
	mux.Handle("GET /api/documents/{id}/threads", h(c.list))
	mux.Handle("POST /api/documents/{id}/threads", h(c.createThread))
	mux.Handle("PATCH /api/threads/{id}", h(c.resolve))
	mux.Handle("POST /api/threads/{id}/comments", h(c.reply))
	mux.Handle("POST /api/threads/{id}/accept", h(c.accept))
	mux.Handle("POST /api/threads/{id}/reject", h(c.reject))
	mux.Handle("PATCH /api/comments/{id}", h(c.edit))
	mux.Handle("DELETE /api/comments/{id}", h(c.delete))
}

// list: quyền được kiểm tra trong service trước khi so ETag; ETag là hash của body.
func (c *Controller) list(w http.ResponseWriter, r *http.Request) error {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	out, err := c.svc.List(r.Context(), httpx.Actor(r).ID, id)
	if err != nil {
		return err
	}
	b, err := json.Marshal(out)
	if err != nil {
		return err
	}
	sum := sha256.Sum256(b)
	etag := `"` + hex.EncodeToString(sum[:16]) + `"`
	w.Header().Set("ETag", etag)
	w.Header().Set("Cache-Control", "private, no-cache")
	if r.Header.Get("If-None-Match") == etag {
		w.WriteHeader(http.StatusNotModified)
		return nil
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_, _ = w.Write(b)
	return nil
}

func status(created bool) int {
	if created {
		return 201
	}
	return 200
}

func (c *Controller) createThread(w http.ResponseWriter, r *http.Request) error {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	var in NewThread
	if err := httpx.Decode(w, r, &in); err != nil {
		return err
	}
	t, created, err := c.svc.CreateThread(r.Context(), httpx.Actor(r), id, in)
	if err != nil {
		return err
	}
	httpx.JSON(w, status(created), t)
	return nil
}

func (c *Controller) resolve(w http.ResponseWriter, r *http.Request) error {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	var body struct {
		Resolved *bool `json:"resolved"`
	}
	if err := httpx.Decode(w, r, &body); err != nil {
		return err
	}
	if body.Resolved == nil {
		return httpx.Invalid("Thiếu resolved.")
	}
	t, err := c.svc.Resolve(r.Context(), httpx.Actor(r).ID, id, *body.Resolved)
	if err != nil {
		return err
	}
	httpx.JSON(w, 200, t)
	return nil
}

func (c *Controller) accept(w http.ResponseWriter, r *http.Request) error {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	actor := httpx.Actor(r).ID
	if _, err := c.svc.editorThread(r.Context(), actor, id); err != nil { // trước khi đọc body, như upload
		return err
	}
	base, err := document.BaseVersion(r)
	if err != nil {
		return err
	}
	name, data, err := document.ReadUpload(w, r)
	if err != nil {
		return err
	}
	out, created, err := c.svc.Accept(r.Context(), actor, id, base, name, data)
	if err != nil {
		return err
	}
	httpx.JSON(w, status(created), out)
	return nil
}

func (c *Controller) reject(w http.ResponseWriter, r *http.Request) error {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	t, err := c.svc.Reject(r.Context(), httpx.Actor(r).ID, id)
	if err != nil {
		return err
	}
	httpx.JSON(w, 200, t)
	return nil
}

func (c *Controller) reply(w http.ResponseWriter, r *http.Request) error {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	var in NewReply
	if err := httpx.Decode(w, r, &in); err != nil {
		return err
	}
	cm, created, err := c.svc.Reply(r.Context(), httpx.Actor(r), id, in)
	if err != nil {
		return err
	}
	httpx.JSON(w, status(created), cm)
	return nil
}

func (c *Controller) edit(w http.ResponseWriter, r *http.Request) error {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	var in struct {
		Body       string      `json:"body"`
		MentionIDs []uuid.UUID `json:"mentionIds"`
	}
	if err := httpx.Decode(w, r, &in); err != nil {
		return err
	}
	cm, err := c.svc.Edit(r.Context(), httpx.Actor(r), id, in.Body, in.MentionIDs)
	if err != nil {
		return err
	}
	httpx.JSON(w, 200, cm)
	return nil
}

func (c *Controller) delete(w http.ResponseWriter, r *http.Request) error {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	if err := c.svc.Delete(r.Context(), httpx.Actor(r).ID, id); err != nil {
		return err
	}
	httpx.NoContent(w)
	return nil
}
