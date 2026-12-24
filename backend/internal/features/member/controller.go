package member

import (
	"net/http"

	"marko/internal/platform/httpx"
)

type Controller struct{ svc *Service }

func NewController(svc *Service) *Controller { return &Controller{svc} }

func (c *Controller) Register(mux *http.ServeMux, auth httpx.Middleware) {
	h := func(f httpx.HandlerFunc) http.Handler { return auth(f) }
	mux.Handle("GET /api/projects/{id}/members", h(c.list))
	mux.Handle("PATCH /api/projects/{id}/members/{userId}", h(c.changeRole))
	mux.Handle("DELETE /api/projects/{id}/members/{userId}", h(c.remove))
	mux.Handle("PATCH /api/projects/{id}/notifications", h(c.notifications))
}

func (c *Controller) list(w http.ResponseWriter, r *http.Request) error {
	pid, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	out, err := c.svc.List(r.Context(), httpx.Actor(r).ID, pid)
	if err != nil {
		return err
	}
	httpx.JSON(w, 200, out)
	return nil
}

func (c *Controller) changeRole(w http.ResponseWriter, r *http.Request) error {
	pid, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	uid, err := httpx.PathUUID(r, "userId")
	if err != nil {
		return err
	}
	var body struct {
		Role Role `json:"role"`
	}
	if err := httpx.Decode(w, r, &body); err != nil {
		return err
	}
	out, err := c.svc.ChangeRole(r.Context(), httpx.Actor(r).ID, pid, uid, body.Role)
	if err != nil {
		return err
	}
	httpx.JSON(w, 200, out)
	return nil
}

func (c *Controller) remove(w http.ResponseWriter, r *http.Request) error {
	pid, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	uid, err := httpx.PathUUID(r, "userId")
	if err != nil {
		return err
	}
	if err := c.svc.Remove(r.Context(), httpx.Actor(r).ID, pid, uid); err != nil {
		return err
	}
	httpx.NoContent(w)
	return nil
}

func (c *Controller) notifications(w http.ResponseWriter, r *http.Request) error {
	pid, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	var body struct {
		EmailEnabled *bool `json:"emailEnabled"`
	}
	if err := httpx.Decode(w, r, &body); err != nil {
		return err
	}
	if body.EmailEnabled == nil {
		return httpx.Invalid("Thiếu emailEnabled.")
	}
	if err := c.svc.SetEmailEnabled(r.Context(), httpx.Actor(r).ID, pid, *body.EmailEnabled); err != nil {
		return err
	}
	httpx.NoContent(w)
	return nil
}
