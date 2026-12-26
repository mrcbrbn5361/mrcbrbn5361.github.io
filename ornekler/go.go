// Kronometre API örneği — Go (sadece standart kütüphane)
// Hem yerel dinamik API hem de GitHub Pages statik API'siyle çalışır.
// Kullanım: go run ornekler/go.go [--izle]
package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"time"
)

type Durum struct {
	API                string             `json:"api"`
	Mode               string             `json:"mode"`
	StartedAt          string             `json:"startedAt"`
	CounterIntervalsMs map[string]int     `json:"counterIntervalsMs"`
	Rates              map[string]float64 `json:"rates"`
	Running            bool               `json:"running"`
	Formatted          string             `json:"formatted"`
	Counters           map[string]int     `json:"counters"`
	TotalTRYText       string             `json:"totalTRYText"`
}

func getir(client *http.Client, url string) ([]byte, int, error) {
	resp, err := client.Get(url)
	if err != nil {
		return nil, 0, err
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(resp.Body)
	return body, resp.StatusCode, err
}

func durumAl(api string, client *http.Client) (*Durum, error) {
	body, status, err := getir(client, api+"/api/durum")
	if err != nil {
		return nil, err
	}
	if status == http.StatusNotFound {
		body, status, err = getir(client, api+"/api/durum.json")
		if err != nil {
			return nil, err
		}
	}
	if status != http.StatusOK {
		return nil, fmt.Errorf("HTTP %d", status)
	}
	var d Durum
	if err := json.Unmarshal(body, &d); err != nil {
		return nil, err
	}
	if d.Mode == "static" {
		d.hesapla()
	}
	return &d, nil
}

func (d *Durum) hesapla() {
	bas, err := time.Parse(time.RFC3339Nano, d.StartedAt)
	if err != nil {
		return
	}
	ms := time.Since(bas).Milliseconds()
	if ms < 0 {
		ms = 0
	}
	araliklar := d.CounterIntervalsMs
	if len(araliklar) == 0 {
		araliklar = map[string]int{"TRY": 1000, "USD": 2000, "EUR": 3000, "GBP": 4000}
	}
	sayaclar := map[string]int{}
	for kod, aralik := range araliklar {
		if aralik <= 0 {
			aralik = 1000
		}
		sayaclar[kod] = int(ms / int64(aralik))
	}
	toplam := float64(sayaclar["TRY"]) +
		float64(sayaclar["USD"])*d.Rates["USD"] +
		float64(sayaclar["EUR"])*d.Rates["EUR"] +
		float64(sayaclar["GBP"])*d.Rates["GBP"]
	sec := ms / 1000
	d.Running = true
	d.Counters = sayaclar
	d.Formatted = fmt.Sprintf("%02d:%02d:%02d", sec/3600, (sec%3600)/60, sec%60)
	d.TotalTRYText = fmt.Sprintf("%.2f", toplam)
}

func main() {
	api := os.Getenv("KRONOMETRE_API")
	if api == "" {
		api = "http://127.0.0.1:8787"
	}
	api = strings.TrimRight(api, "/")
	izle := len(os.Args) > 1 && os.Args[1] == "--izle"
	client := &http.Client{Timeout: 5 * time.Second}

	for {
		d, err := durumAl(api, client)
		if err != nil {
			fmt.Fprintf(os.Stderr, "API'ye ulaşılamadı (%s): %v\n", api, err)
			os.Exit(1)
		}
		durum := "duraklatıldı"
		if d.Running {
			durum = "çalışıyor"
		}
		fmt.Printf("%s | TRY=%d USD=%d EUR=%d GBP=%d | Toplam=%s TRY | %s\n",
			d.Formatted, d.Counters["TRY"], d.Counters["USD"], d.Counters["EUR"], d.Counters["GBP"], d.TotalTRYText, durum)
		if !izle {
			break
		}
		time.Sleep(time.Second)
	}
}
