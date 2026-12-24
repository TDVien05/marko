package auth

import (
	"context"
	"crypto/subtle"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
	"golang.org/x/oauth2"

	"marko/internal/platform/mail"
	"marko/internal/platform/token"
)

// googleHTTP giới hạn thời gian gọi Google; Transport để nil (mặc định) cho test thay thế.
var googleHTTP = &http.Client{Timeout: 10 * time.Second}

func (s *Service) oauthConfig(ctx context.Context) (*oauth2.Config, *oidc.Provider, error) {
	p := s.google.Load()
	if p == nil {
		var err error
		// Nhiều request khởi động nguội có thể cùng discovery, vô hại.
		if p, err = oidc.NewProvider(ctx, "https://accounts.google.com"); err != nil {
			return nil, nil, err
		}
		s.google.Store(p)
	}
	return &oauth2.Config{
		ClientID:     s.cfg.GoogleClientID,
		ClientSecret: s.cfg.GoogleClientSecret,
		RedirectURL:  s.cfg.AppOrigin + "/api/auth/google/callback",
		Endpoint:     p.Endpoint(),
		Scopes:       []string{oidc.ScopeOpenID, "email", "profile"},
	}, p, nil
}

// GoogleStart trả về URL chuyển hướng và giá trị cookie tạm (state, nonce, PKCE verifier, next).
func (s *Service) GoogleStart(ctx context.Context, next string) (authURL, cookie string, err error) {
	ctx = oidc.ClientContext(ctx, googleHTTP)
	cfg, _, err := s.oauthConfig(ctx)
	if err != nil {
		return "", "", err
	}
	state, _ := token.New()
	nonce, _ := token.New()
	verifier := oauth2.GenerateVerifier()
	authURL = cfg.AuthCodeURL(state, oauth2.S256ChallengeOption(verifier),
		oauth2.SetAuthURLParam("nonce", nonce), oauth2.SetAuthURLParam("prompt", "select_account"))
	cookie = url.Values{"s": {state}, "n": {nonce}, "v": {verifier}, "next": {SafeNext(next)}}.Encode()
	return authURL, cookie, nil
}

// GoogleCallback kiểm tra state, đổi code, xác minh id_token (nonce, email_verified) rồi tạo session.
func (s *Service) GoogleCallback(ctx context.Context, code, state, cookie string) (session, next string, err error) {
	ctx = oidc.ClientContext(ctx, googleHTTP)
	vals, perr := url.ParseQuery(cookie)
	if perr != nil || code == "" || state == "" || subtle.ConstantTimeCompare([]byte(vals.Get("s")), []byte(state)) != 1 {
		return "", "", errors.New("state không khớp")
	}
	cfg, provider, err := s.oauthConfig(ctx)
	if err != nil {
		return "", "", err
	}
	tok, err := cfg.Exchange(ctx, code, oauth2.VerifierOption(vals.Get("v")))
	if err != nil {
		return "", "", err
	}
	rawID, _ := tok.Extra("id_token").(string)
	idTok, err := provider.Verifier(&oidc.Config{ClientID: cfg.ClientID}).Verify(ctx, rawID)
	if err != nil {
		return "", "", err
	}
	var claims struct {
		Email         string `json:"email"`
		EmailVerified bool   `json:"email_verified"`
		Name          string `json:"name"`
		Picture       string `json:"picture"`
		Nonce         string `json:"nonce"`
	}
	if err := idTok.Claims(&claims); err != nil {
		return "", "", err
	}
	if subtle.ConstantTimeCompare([]byte(claims.Nonce), []byte(vals.Get("n"))) != 1 || !claims.EmailVerified {
		return "", "", errors.New("id_token không hợp lệ")
	}
	email, ok := mail.Normalize(claims.Email)
	if !ok {
		return "", "", errors.New("email không hợp lệ")
	}
	name, _ := cleanName(claims.Name)
	if name == "" {
		name = email[:strings.IndexByte(email, '@')]
	}
	var avatar *string
	if strings.HasPrefix(claims.Picture, "https://") {
		avatar = &claims.Picture
	}
	u, err := s.findOrCreate(ctx, s.pool, email, name, avatar)
	if err != nil {
		return "", "", err
	}
	if avatar != nil && (u.AvatarURL == nil || *u.AvatarURL != *avatar) {
		if err := s.repo.SetAvatar(ctx, s.pool, u.ID, *avatar); err != nil {
			return "", "", err
		}
	}
	session, err = s.newSession(ctx, s.pool, u)
	return session, SafeNext(vals.Get("next")), err
}
