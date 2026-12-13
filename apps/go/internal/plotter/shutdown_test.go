package plotter

import "testing"

func TestCloseConfirmation(t *testing.T) {
	d := NewService(nil)
	d.state.Down = true
	reject := func() bool {
		if !d.Status().Down {
			t.Fatal("lost state while waiting for operator")
		}
		if err := d.Connect("SIM", ""); err == nil {
			t.Fatal("accepted new work during close")
		}
		return false
	}
	if d.RequestClose(reject, nil) || d.closing {
		t.Fatal("cancel must restore service")
	}
	if !d.RequestClose(func() bool { return true }, nil) || !d.closing {
		t.Fatal("confirmation did not reserve shutdown")
	}
	if d.RequestClose(nil, nil) {
		t.Fatal("duplicate shutdown")
	}
	d.Close()
}
