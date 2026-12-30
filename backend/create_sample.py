from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

file_path = "storage/sample_rfp.pdf"

pdf = canvas.Canvas(file_path, pagesize=A4)

# Page 1
pdf.setFont("Helvetica-Bold", 18)
pdf.drawString(50, 800, "REQUEST FOR PROPOSAL (RFP)")

pdf.setFont("Helvetica", 12)
pdf.drawString(50, 760, "Project: Website Development")
pdf.drawString(50, 730, "Submission Deadline: 15 January 2027")
pdf.drawString(50, 700, "The selected company must develop a responsive website.")
pdf.drawString(50, 670, "The company must provide technical documentation.")
pdf.drawString(50, 640, "The company must provide user training.")

pdf.showPage()

# Page 2
pdf.setFont("Helvetica-Bold", 16)
pdf.drawString(50, 800, "Evaluation Criteria")

pdf.setFont("Helvetica", 12)
pdf.drawString(50, 760, "Technical Proposal: 70 marks")
pdf.drawString(50, 730, "Financial Proposal: 30 marks")
pdf.drawString(50, 700, "Relevant project experience is required.")

pdf.save()

print("Sample RFP PDF created successfully!")
