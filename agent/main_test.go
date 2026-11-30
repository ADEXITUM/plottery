package main

import (
	"bytes"
	"fmt"
	"reflect"
	"testing"
)

type controller struct {
	replies map[string]string
	writes  []string
	pending bytes.Buffer
}

func (c *controller) Write(b []byte) (int, error) {
	command := string(b)
	c.writes = append(c.writes, command)
	reply, found := c.replies[command]
	if !found {
		return 0, fmt.Errorf("unexpected command %q", command)
	}
	c.pending.WriteString(reply)
	return len(b), nil
}

func (c *controller) Read(b []byte) (int, error) {
	return c.pending.Read(b[:3]) // include split lines and CRLF across reads
}

func TestBtWriter(t *testing.T) {
	device := controller{replies: map[string]string{
		"?":    "[MSG:Grbl_ESP32 Ver 1.3a Date 20221114]\r\n[MSG:Using machine:BtWriter]\r\n<Idle|WPos:0,0,0>\r\n",
		"$I\n": "[VER:1.3a.20221114:]\r\n[OPT:MPHB]\r\nok\r\n",
	}}
	var result report
	if err := probe(&device, &result); err != nil {
		t.Fatal(err)
	}
	if result.State != "Idle" || result.Machine != "BtWriter" || result.Build != "1.3a.20221114:" || result.Firmware == "" {
		t.Fatal(result)
	}
	if !reflect.DeepEqual(device.writes, []string{"?", "$I\n"}) {
		t.Fatal(device.writes)
	}
}

func TestBusyController(t *testing.T) {
	device := controller{replies: map[string]string{"?": "<Hold:0|MPos:1,2,3>\n"}}
	var result report
	if err := probe(&device, &result); err != nil || result.State != "Hold:0" || len(device.writes) != 1 {
		t.Fatal(err, result, device.writes)
	}
}

func TestInterruptedBuildQuery(t *testing.T) {
	for _, last := range []string{"error:3", "ALARM:1", "Grbl 1.3a ['$' for help]"} {
		device := controller{replies: map[string]string{"?": "<Idle|WPos:0,0,0>\r\n", "$I\n": "[VER:1.3a.20221114:]\n" + last + "\n"}}
		if err := probe(&device, &report{}); err == nil {
			t.Fatal(last)
		}
	}
}
