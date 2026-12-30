from docx import Document

# Create a new Word document
document = Document()

document.add_heading("COMPANY PROFILE", level=1)

document.add_paragraph("Company Name: TechNova Solutions")
document.add_paragraph("Experience: 5 years in website development")
document.add_paragraph("Services: Web Development and Technical Support")
document.add_paragraph("Team Size: 20 employees")

document.save("storage/sample_company.docx")

print("Sample DOCX created successfully!")
