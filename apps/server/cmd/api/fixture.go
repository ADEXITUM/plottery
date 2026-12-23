//go:build fixture

package main

import (
	"errors"
	"fmt"
	"os"
	"strconv"
	"time"
)

func init() {
	now = func() time.Time {
		b, err := os.ReadFile(os.Getenv("TEST_CLOCK"))
		if err != nil {
			return time.Now()
		}
		n, err := strconv.ParseInt(string(b), 10, 64)
		if err != nil {
			panic(err)
		}
		if os.Getenv("TEST_OFFSET") == "1" {
			return time.Now().Add(time.Duration(n) * time.Millisecond)
		}
		return time.UnixMilli(n)
	}
	send = func(email, code string) error {
		f, err := os.OpenFile(os.Getenv("TEST_MAIL"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0600)
		if err != nil {
			return err
		}
		defer f.Close()
		_, err = fmt.Fprintln(f, email, code)
		if os.Getenv("TEST_FAILURE") == "1" {
			return errors.New("delivery failed")
		}
		return err
	}
}
