package notification

import (
	"net/http"
	"time"

	"github.com/google/uuid"

	"marko/internal/platform/httpx"
)

type Controller struct{ svc *Service }

func NewController(svc *Service) *Controller { return &Controller{svc} }

func (c *Controller) Register(mux *http.ServeMux, required httpx.Middleware) {
	mux.Handle("GET /api/notifications", required(httpx.HandlerFunc(c.list)))
	mux.Handle("POST /api/notifications/read", required(httpx.HandlerFunc(c.read)))
}

func (c *Controller) list(w http.ResponseWriter, r *http.Request) error {
	out, err := c.svc.List(r.Context(), httpx.Actor(r).ID)
	if err != nil {
		return err
	}
	httpx.JSON(w, 200, out)
	return nil
}

// read nhận đúng một trong hai: {ids} (1-50) hoặc {upTo}.
func (c *Controller) read(w http.ResponseWriter, r *http.Request) error {
	var body struct {
		IDs  []uuid.UUID `json:"ids"`
		UpTo *string     `json:"upTo"`
	}
	if err := httpx.Decode(w, r, &body); err != nil {
		return err
	}
	bad := httpx.Invalid("Cần đúng một trong ids (1 đến 50) hoặc upTo.")
	actor := httpx.Actor(r).ID
	switch {
	case (body.IDs != nil) == (body.UpTo != nil):
		return bad
	case body.IDs != nil:
		if len(body.IDs) < 1 || len(body.IDs) > 50 {
			return bad
		}
		if err := c.svc.MarkRead(r.Context(), actor, body.IDs); err != nil {
			return err
		}
	default:
		t, err := time.Parse(time.RFC3339Nano, *body.UpTo)
		if err != nil {
			return bad
		}
		if err := c.svc.MarkReadUpTo(r.Context(), actor, t); err != nil {
			return err
		}
	}
	httpx.NoContent(w)
	return nil
}
