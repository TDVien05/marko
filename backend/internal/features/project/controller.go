package project

import (
	"net/http"

	"marko/internal/platform/httpx"
)

type Controller struct{ svc *Service }

func NewController(svc *Service) *Controller { return &Controller{svc} }

func (c *Controller) Register(mux *http.ServeMux, auth httpx.Middleware) {
	h := func(f httpx.HandlerFunc) http.Handler { return auth(f) }
	mux.Handle("GET /api/projects", h(c.list))
	mux.Handle("POST /api/projects", h(c.create))
	mux.Handle("GET /api/projects/{id}", h(c.get))
	mux.Handle("PATCH /api/projects/{id}", h(c.update))
	mux.Handle("DELETE /api/projects/{id}", h(c.delete))
}

func (c *Controller) list(w http.ResponseWriter, r *http.Request) error {
	out, err := c.svc.List(r.Context(), httpx.Actor(r).ID)
	if err != nil {
		return err
	}
	httpx.JSON(w, 200, out)
	return nil
}

func (c *Controller) create(w http.ResponseWriter, r *http.Request) error {
	var body struct{ Name, Description string }
	if err := httpx.Decode(w, r, &body); err != nil {
		return err
	}
	p, err := c.svc.Create(r.Context(), httpx.Actor(r).ID, body.Name, body.Description)
	if err != nil {
		return err
	}
	httpx.JSON(w, 201, p)
	return nil
}

func (c *Controller) get(w http.ResponseWriter, r *http.Request) error {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	p, err := c.svc.Get(r.Context(), httpx.Actor(r).ID, id)
	if err != nil {
		return err
	}
	httpx.JSON(w, 200, p)
	return nil
}

func (c *Controller) update(w http.ResponseWriter, r *http.Request) error {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	var body struct {
		Name        *string `json:"name"`
		Description *string `json:"description"`
	}
	if err := httpx.Decode(w, r, &body); err != nil {
		return err
	}
	p, err := c.svc.Update(r.Context(), httpx.Actor(r).ID, id, body.Name, body.Description)
	if err != nil {
		return err
	}
	httpx.JSON(w, 200, p)
	return nil
}

func (c *Controller) delete(w http.ResponseWriter, r *http.Request) error {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	var body struct {
		ConfirmName string `json:"confirmName"`
	}
	if err := httpx.Decode(w, r, &body); err != nil {
		return err
	}
	if err := c.svc.Delete(r.Context(), httpx.Actor(r).ID, id, body.ConfirmName); err != nil {
		return err
	}
	httpx.NoContent(w)
	return nil
}
