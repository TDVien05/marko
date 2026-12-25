package invitation

import (
	"net/http"

	"marko/internal/features/member"
	"marko/internal/platform/httpx"
)

type Controller struct{ svc *Service }

func NewController(svc *Service) *Controller { return &Controller{svc} }

// Register: preview dùng optional (khách xem được), còn lại cần đăng nhập.
func (c *Controller) Register(mux *http.ServeMux, required, optional httpx.Middleware) {
	h := func(f httpx.HandlerFunc) http.Handler { return required(f) }
	mux.Handle("GET /api/projects/{id}/invitations", h(c.list))
	mux.Handle("POST /api/projects/{id}/invitations", h(c.invite))
	mux.Handle("POST /api/invitations/{id}/resend", h(c.resend))
	mux.Handle("DELETE /api/invitations/{id}", h(c.revoke))
	mux.Handle("POST /api/invitations/preview", optional(httpx.HandlerFunc(c.preview)))
	mux.Handle("POST /api/invitations/accept", h(c.accept))
	mux.Handle("POST /api/invitations/decline", h(c.decline))
	mux.Handle("GET /api/invitations", h(c.mine))
	mux.Handle("POST /api/invitations/{id}/accept", h(c.acceptByID))
	mux.Handle("POST /api/invitations/{id}/decline", h(c.declineByID))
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

func (c *Controller) invite(w http.ResponseWriter, r *http.Request) error {
	pid, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	var body struct {
		Emails []string    `json:"emails"`
		Role   member.Role `json:"role"`
	}
	if err := httpx.Decode(w, r, &body); err != nil {
		return err
	}
	if body.Role == "" {
		body.Role = member.Member
	}
	res, err := c.svc.Invite(r.Context(), httpx.Actor(r), pid, body.Emails, body.Role)
	if err != nil {
		return err
	}
	httpx.JSON(w, 200, map[string]any{"results": res})
	return nil
}

func (c *Controller) resend(w http.ResponseWriter, r *http.Request) error {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	out, err := c.svc.Resend(r.Context(), httpx.Actor(r), id)
	if err != nil {
		return err
	}
	httpx.JSON(w, 200, out)
	return nil
}

func (c *Controller) revoke(w http.ResponseWriter, r *http.Request) error {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	if err := c.svc.Revoke(r.Context(), httpx.Actor(r).ID, id); err != nil {
		return err
	}
	httpx.NoContent(w)
	return nil
}

type tokenBody struct {
	Token string `json:"token"`
}

func (c *Controller) preview(w http.ResponseWriter, r *http.Request) error {
	var body tokenBody
	if err := httpx.Decode(w, r, &body); err != nil {
		return err
	}
	var p *httpx.Principal
	if v, ok := httpx.PrincipalFrom(r.Context()); ok {
		p = &v
	}
	out, err := c.svc.Preview(r.Context(), body.Token, p)
	if err != nil {
		return err
	}
	w.Header().Set("Cache-Control", "no-store")
	httpx.JSON(w, 200, out)
	return nil
}

func (c *Controller) accept(w http.ResponseWriter, r *http.Request) error {
	var body tokenBody
	if err := httpx.Decode(w, r, &body); err != nil {
		return err
	}
	pid, err := c.svc.Accept(r.Context(), httpx.Actor(r), body.Token)
	if err != nil {
		return err
	}
	httpx.JSON(w, 200, map[string]any{"projectId": pid})
	return nil
}

func (c *Controller) mine(w http.ResponseWriter, r *http.Request) error {
	out, err := c.svc.ListMine(r.Context(), httpx.Actor(r))
	if err != nil {
		return err
	}
	httpx.JSON(w, 200, out)
	return nil
}

func (c *Controller) acceptByID(w http.ResponseWriter, r *http.Request) error {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	pid, err := c.svc.AcceptByID(r.Context(), httpx.Actor(r), id)
	if err != nil {
		return err
	}
	httpx.JSON(w, 200, map[string]any{"projectId": pid})
	return nil
}

func (c *Controller) decline(w http.ResponseWriter, r *http.Request) error {
	var body tokenBody
	if err := httpx.Decode(w, r, &body); err != nil {
		return err
	}
	if err := c.svc.Decline(r.Context(), httpx.Actor(r), body.Token); err != nil {
		return err
	}
	httpx.NoContent(w)
	return nil
}

func (c *Controller) declineByID(w http.ResponseWriter, r *http.Request) error {
	id, err := httpx.PathUUID(r, "id")
	if err != nil {
		return err
	}
	if err := c.svc.DeclineByID(r.Context(), httpx.Actor(r), id); err != nil {
		return err
	}
	httpx.NoContent(w)
	return nil
}
