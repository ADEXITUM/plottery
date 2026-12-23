package monitor

import "golang.org/x/sys/windows"

func disk(path string) (float64, error) {
	p, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return 0, err
	}
	var available, total uint64
	err = windows.GetDiskFreeSpaceEx(p, &available, &total, nil)
	if err != nil || total == 0 {
		return 0, err
	}
	return float64(available) / float64(total), nil
}
