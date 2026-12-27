Add-Type -AssemblyName System.Drawing, PresentationCore
$gdi = (New-Object System.Drawing.Text.InstalledFontCollection).Families.Name
$dw = [System.Windows.Media.Fonts]::SystemFontFamilies.Source
foreach ($f in "IBM Plex Sans", "Source Sans 3") { "{0}: GDI+ {1}, WPF {2}" -f $f, ($gdi -contains $f), ($dw -contains $f) }
